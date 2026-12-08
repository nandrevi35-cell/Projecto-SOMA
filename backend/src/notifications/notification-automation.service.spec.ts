import { NotificationAutomationService, computeFineDays, suspendedMonthlyMinimum } from './notification-automation.service';

// Filas tal como las devuelve getSuspendedDebtCandidates: una fila por cuota de
// loan_capital pendiente/parcial de un socio suspendido (join group_members+users+charges).
function chargeRow(overrides: Partial<{
    group_id: string; user_id: string; first_name: string; telefono: string | null;
    notification_mode: string; head_first_name: string | null; head_telefono: string | null;
    notes: string | null; period: string; amount: string; paid_amount: string | null; due_date: string;
}> = {}) {
    return {
        group_id: 'group-1',
        user_id: 'user-1',
        first_name: 'Arleth',
        telefono: '0984875455',
        notes: 'Capital 2/4 - Préstamo loan-1',
        period: '2026-07',
        amount: '112.50',
        paid_amount: '18.31',
        due_date: '2026-07-15T23:59:59.999Z',
        ...overrides,
    };
}

function makeDb(overrides: Partial<{ candidateRows: any[]; alreadySentUserIds: string[] }> = {}) {
    const alreadySent = new Set(overrides.alreadySentUserIds ?? []);
    const query = jest.fn().mockImplementation((sql: string, params?: any[]) => {
        if (sql.includes('FROM group_members gm') && sql.includes('JOIN charges c')) {
            return Promise.resolve({ rows: overrides.candidateRows ?? [chargeRow()] });
        }
        // Destinatarios (messaging/recipients.ts): el teléfono sale de la ficha del socio.
        if (sql.includes('head_telefono')) {
            const candidates = (overrides.candidateRows ?? [chargeRow()]) as Array<Partial<ReturnType<typeof chargeRow>> & { group_id: string; user_id: string }>;
            const rows = candidates
                .filter((r) => r.group_id === params?.[0] && (params?.[1] as string[]).includes(r.user_id))
                .map((r) => ({
                    user_id: r.user_id, first_name: r.first_name, is_soma: false, telefono: r.telefono,
                    notification_mode: r.notification_mode ?? 'own', head_id: r.head_telefono ? 'head-1' : null,
                    head_first_name: r.head_first_name ?? null, head_telefono: r.head_telefono ?? null,
                }));
            return Promise.resolve({ rows });
        }
        if (sql.includes('SELECT 1 FROM notification_logs') && sql.includes('suspended_capital_weekly')) {
            const userId = params?.[0];
            return Promise.resolve({ rows: alreadySent.has(userId) ? [{ x: 1 }] : [] });
        }
        if (sql.includes('INSERT INTO notification_logs')) {
            return Promise.resolve({ rows: [{ id: `log-${params?.[1]}` }] });
        }
        if (sql.includes('UPDATE notification_logs')) {
            return Promise.resolve({ rows: [] });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return {query,getClient:jest.fn().mockResolvedValue({query:jest.fn(async(sql:string,params:any[])=>/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)||sql.includes('pg_advisory_xact_lock')?{rows:[]}:query(sql,params)),release:jest.fn()})} as any;
}

function makeQueue() {
    return { enqueue: jest.fn().mockResolvedValue(true),recoverPending:jest.fn().mockResolvedValue(undefined) } as any;
}

describe('NotificationAutomationService.runSuspendedDebtReminder', () => {
    it('keeps the same member debts and notification deduplication separate for each group', async () => {
        const db = makeDb({ candidateRows: [chargeRow({ group_id: 'g1', amount: '100', paid_amount: '0' }), chargeRow({ group_id: 'g2', amount: '200', paid_amount: '0' })] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);
        expect(await service.runSuspendedDebtReminder()).toEqual({ evaluated: 2, sent: 2 });
        const messages = queue.enqueue.mock.calls.map(call => call[1]);
        expect(messages[0]).toContain('$100.00');
        expect(messages[1]).toContain('$200.00');
        const checks = db.query.mock.calls.filter(([sql]) => sql.includes('SELECT 1 FROM notification_logs'));
        expect(checks.map(([, params]) => params[3])).toEqual(['g1', 'g2']);
        expect(db.query.mock.calls[0][0]).toContain('COALESCE(automation.enabled, true)');
        expect(db.query.mock.calls[0][0]).toContain('COALESCE(automation.dry_run, false)');
    });

    it('junta las cuotas de un mismo socio en un solo candidato y calcula el pendiente real (amount - paid_amount)', async () => {
        const db = makeDb({
            candidateRows: [
                chargeRow({ notes: 'Capital 2/4 - Préstamo loan-1', amount: '112.50', paid_amount: '18.31' }),
                chargeRow({ notes: 'Capital 3/4 - Préstamo loan-1', amount: '112.50', paid_amount: '0' }),
            ],
        });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder();

        expect(result).toEqual({ evaluated: 1, sent: 1 });
        expect(queue.enqueue).toHaveBeenCalledTimes(1);
        const [phone, message] = queue.enqueue.mock.calls[0];
        expect(phone).toBe('0984875455');
        expect(message).toContain('todavía debes *$206.69*');
        expect(message).not.toContain('Capital 2/4');
    });

    it('no manda nada si el capital pendiente ya llegó a $0 (cuota cerrada)', async () => {
        const db = makeDb({ candidateRows: [chargeRow({ amount: '112.50', paid_amount: '112.50' })] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder();

        expect(result).toEqual({ evaluated: 0, sent: 0 });
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('no manda nada si el socio no tiene teléfono registrado', async () => {
        const db = makeDb({ candidateRows: [chargeRow({ telefono: null })] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder();

        expect(result).toEqual({ evaluated: 1, sent: 0 });
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('con avisos al jefe de familia, le llega a él y le dice por quién le escribe', async () => {
        const db = makeDb({ candidateRows: [chargeRow({ notification_mode: 'head_only', head_first_name: 'Rosa', head_telefono: '0991112222' })] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        expect(await service.runSuspendedDebtReminder()).toEqual({ evaluated: 1, sent: 1 });
        const [phone, message] = queue.enqueue.mock.calls[0];
        expect(phone).toBe('0991112222');
        expect(message).toContain('Hola, Rosa. Te escribimos por Arleth.');
    });

    it('no vuelve a mandar al mismo socio si ya se le envió esta semana (dedup)', async () => {
        const db = makeDb({ candidateRows: [chargeRow()], alreadySentUserIds: ['user-1'] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder();

        expect(result).toEqual({ evaluated: 1, sent: 0 }); // sigue siendo candidato, solo no se reenvía
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('groupIdFilter (botón de prueba manual) solo evalúa ese grupo', async () => {
        const db = makeDb({
            candidateRows: [
                chargeRow({ user_id: 'user-1', group_id: 'group-1' }),
                chargeRow({ user_id: 'user-2', group_id: 'group-2', first_name: 'Milton', telefono: '0991782113' }),
            ],
        });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder('group-2');

        expect(result).toEqual({ evaluated: 1, sent: 1 });
        expect(queue.enqueue).toHaveBeenCalledWith('0991782113', expect.any(String), expect.any(Function), expect.objectContaining({logIds:expect.any(Array)}));
    });
});

describe('suspendedMonthlyMinimum', () => {
    it('distribuye el saldo real entre septiembre y diciembre', () => {
        expect(suspendedMonthlyMinimum(319.19, new Date('2026-09-15T15:00:00.000Z'))).toEqual({ amount: 79.8, monthName: 'septiembre' });
    });

    it('recalcula con menos meses cuando entra octubre, aunque no existan pagos', () => {
        expect(suspendedMonthlyMinimum(319.19, new Date('2026-10-01T15:00:00.000Z'))).toEqual({ amount: 106.4, monthName: 'octubre' });
    });

    it('usa el saldo reducido por un abono al recalcular el nuevo mes', () => {
        expect(suspendedMonthlyMinimum(289.19, new Date('2026-10-01T15:00:00.000Z'))).toEqual({ amount: 96.4, monthName: 'octubre' });
    });
});

describe('computeFineDays', () => {
    // anchors=[1,15] (vencimientos del grupo), interval=4 -- caso real de producción.
    // Caso real: un socio con la cuota vencida el 15 de agosto no recibió NINGÚN aviso
    // el 16 -- el cron sí lo detectó ("3 members with debt") pero encoló 0
    // notificaciones porque el 16 no estaba en la grilla vieja.
    it('el día siguiente a cada ancla SIEMPRE está en la grilla -- nunca se salta el primer día de mora', () => {
        const days = computeFineDays(2026, 7 /* agosto, 0-index */, 4, [1, 15]);
        expect(days.has(16)).toBe(true); // el bug real: faltaba
        expect(days.has(2)).toBe(true);  // mismo caso para el ancla del 1
    });

    it('el día del ancla en sí NUNCA está en la grilla (todavía no puede haber multa viva ese día)', () => {
        const days = computeFineDays(2026, 7, 4, [1, 15]);
        expect(days.has(1)).toBe(false);
        expect(days.has(15)).toBe(false);
    });

    it('mantiene el intervalo cada N días después del primer día de mora, hasta la próxima ancla', () => {
        const days = computeFineDays(2026, 7 /* agosto, 31 días */, 4, [1, 15]);
        expect([...days].sort((a, b) => a - b)).toEqual([2, 6, 10, 14, 16, 20, 24, 28]);
    });

    it('respeta meses cortos (no genera un día que no existe)', () => {
        const days = computeFineDays(2026, 1 /* febrero, 28 días en 2026 */, 4, [1, 15]);
        expect([...days].every(d => d <= 28)).toBe(true);
    });
});

// Cargo tipo 'fee', pending y vencido hace rato (mismo shape que devuelve el JOIN
// charges+users+loans de resolveMessages) -- listo para generar multa fresh si el
// groupConfig trae fineType.
function overdueFeeChargeRow(overrides: Partial<{
    user_id: string; first_name: string; telefono: string | null;
    amount: string; paid_amount: string | null; fine_amount: string | null;
    due_date: string; period: string; type: string; status: string; interest_waived: boolean;
}> = {}) {
    return {
        id: 'charge-1',
        user_id: 'user-1',
        type: 'fee',
        amount: '50.00',
        paid_amount: '0',
        fine_amount: '0',
        due_date: '2020-01-01T23:59:59.999Z',
        period: '2019-12',
        status: 'pending',
        notes: null,
        loan_id: null,
        interest_waived: false,
        first_name: 'María',
        telefono: '0999999999',
        loan_amount: null,
        loan_interest_rate: null,
        ...overrides,
    };
}

function memberRow(overrides: Partial<{ user_id: string; first_name: string; telefono: string | null; family_head_id: string | null; notification_mode: string; status: string; }> = {}) {
    return {
        user_id: 'user-1',
        first_name: 'María',
        telefono: '0999999999',
        family_head_id: null,
        notification_mode: 'own',
        status: 'active',
        ...overrides,
    };
}

function makeFullDb(overrides: Partial<{
    chargeRows: any[]; memberRows: any[]; groupName: string; modulesConfig: any;
    memberDedupUserIds: string[]; adminAlreadySentToday: boolean; welcomedUserIds: string[];
}> = {}) {
    const memberDedup = new Set(overrides.memberDedupUserIds ?? []);
    const welcomed = overrides.welcomedUserIds ?? [];
    const adminAlreadySentToday = overrides.adminAlreadySentToday ?? false;
    const query = jest.fn().mockImplementation((sql: string, params?: any[]) => {
        if (sql.includes('FROM notification_automation_config')) {
            return Promise.resolve({
                rows: [{
                    group_id: 'group-1', enabled: true, day1_reminder_enabled: true, day15_reminder_enabled: true,
                    payment_days: [1, 15], fine_notice_enabled: true, fine_notice_interval_days: 1, dry_run: false,
                }],
            });
        }
        if (sql.includes('FROM savings_groups')) {
            return Promise.resolve({ rows: [{ name: overrides.groupName ?? 'Grupo Test', modules_config: overrides.modulesConfig ?? { fees: { fineType: 'fixed', fineAmount: 5 } } }] });
        }
        if (sql.includes('FROM charges c') && sql.includes('JOIN loans l')) {
            return Promise.resolve({ rows: overrides.chargeRows ?? [overdueFeeChargeRow()] });
        }
        if (sql.includes('FROM group_members gm') && sql.includes('JOIN users u')) {
            return Promise.resolve({ rows: overrides.memberRows ?? [memberRow()] });
        }
        // Dedup por dueño de deuda (mensaje al socio) -- distingue de la de abajo por NO tener 'fine_admin_summary'.
        if (sql.includes('SELECT 1 FROM notification_logs') && sql.includes("category = 'consolidated'")) {
            const userId = params?.[1];
            return Promise.resolve({ rows: memberDedup.has(userId) ? [{ x: 1 }] : [] });
        }
        if (sql.includes('SELECT 1 FROM notification_logs') && sql.includes('fine_admin_summary')) {
            return Promise.resolve({ rows: adminAlreadySentToday ? [{ x: 1 }] : [] });
        }
        if (sql.includes("subtype = 'group_welcome'")) {
            return Promise.resolve({ rows: welcomed.map((user_id) => ({ user_id })) });
        }
        if (sql.includes('SELECT count(*)::int AS n FROM notification_logs')) {
            return Promise.resolve({ rows: [{ n: 0 }] });
        }
        if (sql.includes('INSERT INTO notification_logs')) {
            return Promise.resolve({ rows: [{ id: `log-${Math.random()}` }] });
        }
        if (sql.includes('UPDATE notification_logs')) {
            return Promise.resolve({ rows: [] });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return {query,getClient:jest.fn().mockResolvedValue({query:jest.fn(async(sql:string,params:any[])=>/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)||sql.includes('pg_advisory_xact_lock')?{rows:[]}:query(sql,params)),release:jest.fn()})} as any;
}

describe('NotificationAutomationService admin fine summary', () => {
    const OLD_ENV = process.env;
    beforeEach(() => {
        process.env = { ...OLD_ENV, ADMIN_WHATSAPP_PHONE: '0968880017' };
    });
    afterAll(() => {
        process.env = OLD_ENV;
    });

    it('manda UN único mensaje al admin con la multa fresca del socio, además del mensaje normal al socio', async () => {
        const db = makeFullDb();
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        await service.runNow('group-1');

        // Un envío al socio (0999999999) y uno solo al admin (0968880017).
        expect(queue.enqueue).toHaveBeenCalledTimes(2);
        const adminCall = queue.enqueue.mock.calls.find((c: any[]) => c[0] === '0968880017');
        expect(adminCall).toBeDefined();
        const [, adminMessage, , options] = adminCall!;
        expect(adminMessage).toContain('María');
        expect(adminMessage).toContain('$5.00'); // fineType fixed, fineAmount 5
        expect(adminMessage).toContain('1 persona con multas');
        expect(adminMessage).toContain('Total calculado: $5.00');
        expect(options).toMatchObject({ priority: 'high',logIds:expect.any(Array) });
        // El recordatorio de una sola persona no habla de «cada persona» ni de «*Tu cuenta:*».
        const memberMessage = String(((queue as { enqueue: jest.Mock }).enqueue.mock.calls as Array<[string, string]>).find((c) => c[0] === '0999999999')?.[1]);
        expect(memberMessage).toContain('Esto es lo que tienes por pagar:');
        expect(memberMessage).not.toContain('cada persona');
        expect(memberMessage).not.toContain('*Tu cuenta:*');
    });

    it('no manda resumen al admin si nadie tiene multa fresca hoy (solo recordatorio de pago)', async () => {
        const db = makeFullDb({
            chargeRows: [overdueFeeChargeRow({ due_date: '2099-01-01T23:59:59.999Z', period: '2099-01' })], // aún no vencido
        });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        await service.runNow('group-1');

        expect(queue.enqueue).not.toHaveBeenCalledWith('0968880017', expect.any(String), expect.any(Function), expect.anything());
    });

    it('no manda resumen al admin si ADMIN_WHATSAPP_PHONE no está configurado', async () => {
        delete process.env.ADMIN_WHATSAPP_PHONE;
        const db = makeFullDb();
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        await service.runNow('group-1');

        expect(queue.enqueue).toHaveBeenCalledTimes(1); // solo el mensaje al socio
        expect(queue.enqueue).not.toHaveBeenCalledWith('0968880017', expect.anything(), expect.anything(), expect.anything());
    });

    it('quien recibió hoy la bienvenida del ciclo no recibe además el recordatorio', async () => {
        const db = makeFullDb({ welcomedUserIds: ['user-1'] });
        const queue = makeQueue();
        await new NotificationAutomationService(db, {} as any, queue).runNow('group-1');
        expect(queue.enqueue).not.toHaveBeenCalledWith('0999999999', expect.anything(), expect.anything(), expect.anything());
    });

    it('no duplica el aviso al admin si ya se le mandó hoy por este grupo (dedup)', async () => {
        const db = makeFullDb({ adminAlreadySentToday: true, memberDedupUserIds: ['user-1'] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        await service.runNow('group-1');

        expect(queue.enqueue).not.toHaveBeenCalledWith('0968880017', expect.anything(), expect.anything(), expect.anything());
    });
});

describe('Notification automation preview mode', () => {
    it('does not queue WhatsApp or register deliveries in preview mode', async () => {
        const db = makeFullDb();
        const original = db.query.getMockImplementation();
        db.query.mockImplementation((sql: string, params?: any[]) => sql.includes('FROM notification_automation_config')
            ? Promise.resolve({ rows: [{ enabled: true, dry_run: true, payment_days: [1, 15], fine_notice_enabled: true, fine_notice_interval_days: 1 }] })
            : original(sql, params));
        const queue = makeQueue();
        const result = await new NotificationAutomationService(db, {} as any, queue).runNow('group-1');
        expect(result.sent).toBe(0);
        expect(queue.enqueue).not.toHaveBeenCalled();
        expect(db.query.mock.calls.some(([sql]: [string]) => sql.includes('INSERT INTO notification_logs'))).toBe(false);
    });
});

describe('recordatorio diario: un mensaje por teléfono y la cuenta para pagar', () => {
    const sent = (queue: { enqueue: jest.Mock }) => (queue.enqueue.mock.calls as Array<[string, string]>);

    it('dos socios con el mismo celular reciben UN mensaje, con el nombre de cada uno', async () => {
        const db: unknown = makeFullDb({
            chargeRows: [overdueFeeChargeRow(), overdueFeeChargeRow({ user_id: 'user-2', first_name: 'Ana' })],
            memberRows: [memberRow(), memberRow({ user_id: 'user-2', first_name: 'Ana' })],
        });
        const queue: { enqueue: jest.Mock } = makeQueue() as { enqueue: jest.Mock };
        await new NotificationAutomationService(db as never, {} as never, queue as never).runNow('group-1');
        const toMember = sent(queue).filter((c) => c[0] === '0999999999');
        expect(toMember).toHaveLength(1);
        expect(toMember[0][1]).toContain('María y Ana');
        expect(toMember[0][1]).toContain('*María:*');
        expect(toMember[0][1]).toContain('*Ana:*');
        expect(toMember[0][1]).not.toContain('Tu cuenta');
    });

    it('avisos «a los dos» con el número del jefe: UN mensaje al jefe con las dos deudas', async () => {
        const db: unknown = makeFullDb({
            chargeRows: [overdueFeeChargeRow({ user_id: 'head' , first_name: 'Rosa' }), overdueFeeChargeRow({ user_id: 'kid', first_name: 'Eva' })],
            memberRows: [
                memberRow({ user_id: 'head', first_name: 'Rosa' }),
                memberRow({ user_id: 'kid', first_name: 'Eva', family_head_id: 'head', notification_mode: 'both' }),
            ],
        });
        const queue: { enqueue: jest.Mock } = makeQueue() as { enqueue: jest.Mock };
        await new NotificationAutomationService(db as never, {} as never, queue as never).runNow('group-1');
        const toPhone = sent(queue).filter((c) => c[0] === '0999999999');
        expect(toPhone).toHaveLength(1);
        expect(toPhone[0][1]).toContain('*Tu cuenta:*');
        expect(toPhone[0][1]).toContain('*Eva:*');
    });

    it('si la cuenta del grupo está registrada, el aviso dice a dónde pagar', async () => {
        const db: unknown = makeFullDb({
            modulesConfig: { fees: { fineType: 'fixed', fineAmount: 5 }, receipts: { destinationAccount: '2200001111', destinationName: 'Caja Prueba' } },
        });
        const queue: { enqueue: jest.Mock } = makeQueue() as { enqueue: jest.Mock };
        await new NotificationAutomationService(db as never, {} as never, queue as never).runNow('group-1');
        const message = sent(queue).find((c) => c[0] === '0999999999')?.[1];
        expect(message).toContain('*Cuenta para pagar:* N.º 2200001111, a nombre de Caja Prueba.');
    });

    it('sin cuenta registrada no la menciona', async () => {
        const queue: { enqueue: jest.Mock } = makeQueue() as { enqueue: jest.Mock };
        await new NotificationAutomationService(makeFullDb() as never, {} as never, queue as never).runNow('group-1');
        expect(sent(queue).find((c) => c[0] === '0999999999')?.[1]).not.toContain('Cuenta para pagar');
    });
});
