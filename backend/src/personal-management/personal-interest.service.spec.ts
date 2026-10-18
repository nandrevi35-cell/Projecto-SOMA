import { PersonalInterestService } from './personal-interest.service';
import { interestCents, toCents } from './personal-interest';

// Base de datos en memoria que reproduce solo lo que el servicio necesita. Lo importante a
// verificar no es SQL sino las DECISIONES: cuándo se devenga, cuántos días cubre, sobre qué
// saldo y que nunca se duplique un día.
type Row = Record<string, any>;

function makeFakeDb(opts: { settings?: Row | null; opening?: number; holidays?: string[]; capital?: number } = {}) {
    const state = {
        settings: (opts.settings === null ? null : {
            enabled: true, annual_rate: '0.0466', day_basis: 360, include_group_capital: true,
            start_on: '2026-10-19', account_label: 'Cuenta de interés flexible', category_id: 'cat-1', ...opts.settings,
        }) as Row | null,
        opening: opts.opening ?? 2671.13,
        holidays: opts.holidays ?? [],
        transactions: [] as Array<{ id: string; kind: string; amount: number; occurred_on: string; description: string; notes: string }>,
        accruals: [] as Array<Row>,
    };
    let seq = 0;

    const run = async (sql: string, params: any[] = []) => {
        if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql.trim())) return { rows: [], rowCount: 0 };
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };
        if (sql.includes('FROM personal_interest_settings WHERE user_id')) {
            return { rows: state.settings ? [state.settings] : [], rowCount: state.settings ? 1 : 0 };
        }
        if (sql.includes('max(accrual_on)')) {
            const last = state.accruals.map((a) => a.accrual_on).sort().at(-1) ?? null;
            return { rows: [{ last }], rowCount: 1 };
        }
        if (sql.includes('FROM bank_holidays')) return { rows: state.holidays.map((h) => ({ holiday_on: h })), rowCount: state.holidays.length };
        if (sql.includes('FROM personal_group_links')) return { rows: opts.capital ? [{ id: 'g-1' }] : [], rowCount: opts.capital ? 1 : 0 };
        if (sql.includes('FROM personal_categories')) return { rows: [{ id: 'cat-1' }], rowCount: 1 };
        if (sql.includes('FROM personal_profiles WHERE user_id = $1 AND is_active')) return { rows: [{ '?column?': 1 }], rowCount: 1 };
        if (sql.includes('INSERT INTO personal_interest_settings')) {
            const [, enabled, annualRate, effectiveRate, dayBasis, includeCapital, startOn, label] = params;
            state.settings = { enabled, annual_rate: String(annualRate), effective_rate: String(effectiveRate), day_basis: dayBasis, include_group_capital: includeCapital, start_on: startOn, account_label: label, category_id: 'cat-1' };
            return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM personal_interest_accruals WHERE user_id = $1 AND accrual_on')) {
            const found = state.accruals.some((a) => a.accrual_on === params[1]);
            return { rows: found ? [{ '?column?': 1 }] : [], rowCount: found ? 1 : 0 };
        }
        if (sql.includes('p.opening_balance +')) {
            const on = params[1];
            const net = state.transactions.filter((t) => t.occurred_on <= on).reduce((s, t) => s + (t.kind === 'income' ? t.amount : -t.amount), 0);
            return { rows: [{ balance: (state.opening + net).toFixed(2) }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO personal_transactions')) {
            const id = `tx-${++seq}`;
            state.transactions.push({ id, kind: 'income', amount: Number(params[2]), occurred_on: params[3], description: params[4], notes: params[5] });
            return { rows: [{ id }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO personal_interest_accruals')) {
            const [, accrualOn, days, personal, capital, base, rate, basis, computed, estimated, txId] = params;
            state.accruals.push({ accrual_on: accrualOn, days, personal_balance: personal, group_capital: capital, base_balance: base, rate, basis, computed_amount: computed, estimated, transaction_id: txId });
            return { rows: [], rowCount: 1 };
        }
        throw new Error(`Consulta inesperada: ${sql.slice(0, 90)}`);
    };

    const client = { query: jest.fn(run), release: jest.fn() };
    const db = { query: jest.fn(run), getClient: jest.fn().mockResolvedValue(client) } as any;
    const reports = { getMonthlyMetrics: jest.fn().mockResolvedValue({ global: { physicalCash: opts.capital ?? 0 } }) } as any;
    return { state, service: new PersonalInterestService(db, reports) };
}

/** Fija la hora de Ecuador (UTC-5): `ecuador('2026-10-20', '00:31')`. */
function ecuador(date: string, time: string) {
    jest.setSystemTime(new Date(`${date}T${time}:00-05:00`));
}

describe('PersonalInterestService.accrueForUser: el interés se entrega a las 00:30 del día siguiente', () => {
    beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }));
    afterEach(() => jest.useRealTimers());

    it('no hace nada si el interés está desactivado o nunca se configuró', async () => {
        const off = makeFakeDb({ settings: { enabled: false } });
        ecuador('2026-10-20', '00:31');
        await expect(off.service.accrueForUser('u1')).resolves.toEqual({ created: 0, days: [] });
        const never = makeFakeDb({ settings: null });
        await expect(never.service.accrueForUser('u1')).resolves.toEqual({ created: 0, days: [] });
        expect(off.state.accruals).toHaveLength(0);
    });

    it('el del lunes NO se registra ese mismo lunes ni antes de las 00:30 del martes', async () => {
        const { service, state } = makeFakeDb({ settings: { start_on: '2026-10-19' }, capital: 2079.94 });
        ecuador('2026-10-19', '23:56'); // lunes por la noche: todavía no se entrega
        await expect(service.accrueForUser('u1')).resolves.toEqual({ created: 0, days: [] });
        ecuador('2026-10-20', '00:10'); // martes, antes de las 00:30
        await expect(service.accrueForUser('u1')).resolves.toEqual({ created: 0, days: [] });
        expect(state.accruals).toHaveLength(0);
    });

    it('el del lunes 19 se registra el martes 20 a las 00:30, con fecha del lunes', async () => {
        const { service, state } = makeFakeDb({ settings: { start_on: '2026-10-19' }, capital: 2079.94 });
        ecuador('2026-10-20', '00:31');
        await expect(service.accrueForUser('u1')).resolves.toEqual({ created: 1, days: ['2026-10-19'] });
        expect(state.accruals[0].estimated).toBe(false); // llegó a tiempo: no es una estimación

        // Saldo base = personal (2671,13) + capital del grupo (2079,94) = 4751,07; el lunes cubre 1 día.
        expect(Number(state.accruals[0].base_balance)).toBeCloseTo(4751.07, 2);
        expect(state.accruals[0].days).toBe(1);
        expect(Number(state.accruals[0].computed_amount)).toBe(interestCents(toCents(4751.07), 0.0466, 360, 1) / 100);
        // Un ingreso con la fecha del día cubierto (lunes), no la del día en que se registra
        expect(state.transactions).toHaveLength(1);
        expect(state.transactions[0]).toMatchObject({ kind: 'income', occurred_on: '2026-10-19' });
        expect(state.transactions[0].notes).toContain('1 día');
    });

    it('es idempotente: correr la entrega dos veces no duplica el día', async () => {
        const { service, state } = makeFakeDb({ capital: 2079.94 });
        ecuador('2026-10-20', '00:31');
        await service.accrueForUser('u1');
        await expect(service.accrueForUser('u1')).resolves.toEqual({ created: 0, days: [] });
        expect(state.accruals).toHaveLength(1);
        expect(state.transactions).toHaveLength(1);
    });

    it('el del viernes se entrega el sábado a las 00:30 y cubre 3 días (viernes, sábado y domingo)', async () => {
        const { service, state } = makeFakeDb({ settings: { start_on: '2026-10-23' }, capital: 2079.94 });
        ecuador('2026-10-23', '23:59'); // viernes por la noche: todavía no
        await expect(service.accrueForUser('u1')).resolves.toEqual({ created: 0, days: [] });
        ecuador('2026-10-24', '00:31'); // sábado 00:31
        await service.accrueForUser('u1');
        expect(state.accruals).toHaveLength(1);
        expect(state.accruals[0].accrual_on).toBe('2026-10-23');
        expect(state.accruals[0].days).toBe(3);
        expect(Number(state.accruals[0].computed_amount)).toBe(interestCents(toCents(4751.07), 0.0466, 360, 3) / 100);
        expect(state.transactions[0].notes).toContain('3 días');
    });

    it('un feriado entre semana alarga el pago del día anterior (caso real: jueves 08/10 cubre 4 días)', async () => {
        const { service, state } = makeFakeDb({ settings: { start_on: '2026-10-08', annual_rate: '0.0466' }, holidays: ['2026-10-09'], opening: 1946.11 });
        ecuador('2026-10-09', '00:31');
        await service.accrueForUser('u1');
        expect(state.accruals[0].days).toBe(4);
        expect(Number(state.accruals[0].computed_amount)).toBe(1.01); // lo que pagó el banco
    });

    it('capitaliza: la base de cada día incluye el interés de los anteriores', async () => {
        const { service, state } = makeFakeDb({ settings: { start_on: '2026-10-19' }, capital: 0, opening: 1000000 });
        ecuador('2026-10-22', '10:00'); // jueves por la mañana: recupera lunes, martes y miércoles
        const result = await service.accrueForUser('u1');
        expect(result.days).toEqual(['2026-10-19', '2026-10-20', '2026-10-21']);
        const bases = state.accruals.map((a) => Number(a.base_balance));
        expect(bases[1]).toBeCloseTo(bases[0] + Number(state.accruals[0].computed_amount), 2);
        expect(bases[2]).toBeCloseTo(bases[1] + Number(state.accruals[1].computed_amount), 2);
        // Se registraron con horas de retraso: el capital de los grupos es el "en vivo", así que quedan marcados.
        expect(state.accruals.every((a) => a.estimated === true)).toBe(true);
    });

    it('no incluye el capital de los grupos si así se configuró', async () => {
        const { service, state } = makeFakeDb({ settings: { include_group_capital: false }, capital: 2079.94 });
        ecuador('2026-10-20', '00:31');
        await service.accrueForUser('u1');
        expect(Number(state.accruals[0].base_balance)).toBeCloseTo(2671.13, 2);
        expect(Number(state.accruals[0].group_capital)).toBe(0);
    });

    it('con saldo cero registra el día pero no crea un ingreso de $0', async () => {
        const { service, state } = makeFakeDb({ opening: 0, capital: 0 });
        ecuador('2026-10-20', '00:31');
        await service.accrueForUser('u1');
        expect(state.accruals).toHaveLength(1);
        expect(state.accruals[0].transaction_id).toBeNull();
        expect(state.transactions).toHaveLength(0);
    });

    it('el sábado y el domingo no devengan nada por sí mismos (lo cubre el viernes)', async () => {
        const { service, state } = makeFakeDb({ settings: { start_on: '2026-10-24' } });
        ecuador('2026-10-26', '00:31'); // lunes 00:31: lo último entregado es el domingo
        await expect(service.accrueForUser('u1')).resolves.toEqual({ created: 0, days: [] });
        expect(state.accruals).toHaveLength(0);
        ecuador('2026-10-27', '00:31'); // martes 00:31: se entrega el del lunes 26
        await expect(service.accrueForUser('u1')).resolves.toEqual({ created: 1, days: ['2026-10-26'] });
    });
});

describe('PersonalInterestService.updateSettings: tasa efectiva y nominal', () => {
    beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }));
    afterEach(() => jest.useRealTimers());

    it('guarda la efectiva del tarifario y deriva la nominal (4,75 % -> 4,6496 %)', async () => {
        const { service, state } = makeFakeDb({ settings: null });
        ecuador('2026-10-18', '10:00');
        const result = await service.updateSettings('u1', { enabled: true, effectiveRate: 0.0475 }, 'admin');
        expect(Number(state.settings!.effective_rate)).toBe(0.0475);
        expect(Number(state.settings!.annual_rate)).toBe(0.046496);
        expect(result).toMatchObject({ enabled: true, effectiveRate: 0.0475, annualRate: 0.046496, startOn: '2026-10-19' });
    });

    it('si solo se da la nominal, calcula la efectiva a la inversa', async () => {
        const { service } = makeFakeDb({ settings: null });
        ecuador('2026-10-18', '10:00');
        const result = await service.updateSettings('u1', { enabled: true, annualRate: 0.046496 }, 'admin');
        expect(result.annualRate).toBe(0.046496);
        expect(result.effectiveRate).toBeCloseTo(0.0475, 6);
    });

    it('sin tasa explícita usa la del tarifario por defecto', async () => {
        const { service } = makeFakeDb({ settings: null });
        ecuador('2026-10-18', '10:00');
        const result = await service.updateSettings('u1', { enabled: true }, 'admin');
        expect(result.effectiveRate).toBe(0.0475);
        expect(result.annualRate).toBe(0.046496);
    });

    it('una configuración antigua sin efectiva guardada la deriva de la nominal', async () => {
        const { service } = makeFakeDb({ settings: { annual_rate: '0.0466' } });
        const settings = await service.getSettings('u1');
        expect(settings.effectiveRate).toBeGreaterThan(0.0476);
        expect(settings.annualRate).toBe(0.0466);
    });
});

describe('PersonalInterestService.getProjection: modelo predictivo', () => {
    beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }));
    afterEach(() => jest.useRealTimers());

    // Mismos números que la simulación independiente (Python): base 4.761,07 desde el lunes 19/10/2026.
    const HOLIDAYS = ['2026-11-02', '2026-11-03', '2026-12-25', '2027-01-01'];
    const project = (opts: Parameters<typeof makeFakeDb>[0] = {}) => makeFakeDb({
        settings: { annual_rate: '0.046496', effective_rate: '0.0475', start_on: '2026-10-19' }, opening: 2681.13, capital: 2079.94, holidays: HOLIDAYS, ...opts,
    });

    it('proyecta desde mañana con el saldo actual (personal + capital de grupos)', async () => {
        ecuador('2026-10-18', '12:00');
        const result = await project().service.getProjection('u1', 3, 0);
        expect(result.baseBalance).toBeCloseTo(4761.07, 2);
        expect(result.fromDate).toBe('2026-10-19');
        expect(result.months.map((m) => [m.month, m.interest, m.partial])).toEqual([
            ['2026-10', 9.87, true], ['2026-11', 16.7, false], ['2026-12', 21.08, false],
        ]);
        expect(result.totalInterest).toBe(47.65);
    });

    it('un aporte mensual sube la proyección', async () => {
        ecuador('2026-10-18', '12:00');
        const result = await project().service.getProjection('u1', 3, 200);
        expect(result.totalInterest).toBe(49.99);
        expect(result.monthlyDeposit).toBe(200);
    });

    it('funciona aunque el interés aún no esté activado, para ver qué rendiría', async () => {
        ecuador('2026-10-18', '12:00');
        const result = await project({ settings: { enabled: false, annual_rate: '0.046496', effective_rate: '0.0475', start_on: null } }).service.getProjection('u1', 1, 0);
        expect(result.totalInterest).toBeGreaterThan(0);
        expect(result.fromDate).toBe('2026-10-19');
    });

    it('avisa que es aproximado cuando el horizonte supera los feriados cargados', async () => {
        ecuador('2026-10-18', '12:00');
        expect((await project().service.getProjection('u1', 1, 0)).approximate).toBe(false);
        expect((await project().service.getProjection('u1', 24, 0)).approximate).toBe(true);
        expect((await project().service.getProjection('u1', 24, 0)).holidaysKnownUntil).toBe('2027-01-01');
    });

    it('acota el horizonte y el aporte a valores razonables', async () => {
        ecuador('2026-10-18', '12:00');
        const result = await project().service.getProjection('u1', 500, -50);
        expect(result.months.length).toBeLessThanOrEqual(36);
        expect(result.monthlyDeposit).toBe(0);
    });

    it('si el interés empieza más adelante, proyecta desde esa fecha', async () => {
        ecuador('2026-10-18', '12:00');
        const result = await project({ settings: { annual_rate: '0.046496', effective_rate: '0.0475', start_on: '2026-11-04' } }).service.getProjection('u1', 2, 0);
        expect(result.fromDate).toBe('2026-11-04');
    });
});
