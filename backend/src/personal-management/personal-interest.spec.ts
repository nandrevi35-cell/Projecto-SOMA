import {
    addDays, businessDaysBetween, DEFAULT_ANNUAL_RATE, daysCovered, effectiveFromNominal, formatRate, interestCents, isBusinessDay,
    nominalFromEffective, quoteInterest, toCents, weekday,
} from './personal-interest';

// Pagos REALES de interés del banco (cuenta de interés flexible), 27/08 – 16/10/2026:
// [fecha contable, saldo base al cierre del día, días que cubre, interés que acreditó el banco].
// Son la verdad contra la que se valida la fórmula.
const BANK_PAYMENTS: Array<[string, number, number, number]> = [
    ['2026-08-27', 894.9, 1, 0.12],
    ['2026-08-28', 910.02, 3, 0.35],
    ['2026-08-31', 910.47, 1, 0.12],
    ['2026-09-01', 1131.09, 1, 0.15],
    ['2026-09-02', 1113.69, 1, 0.14],
    ['2026-09-03', 1131.76, 1, 0.15],
    ['2026-09-04', 1202.62, 3, 0.47],
    ['2026-09-07', 1241.09, 1, 0.16],
    ['2026-09-08', 1641.25, 1, 0.21],
    ['2026-09-09', 1641.46, 1, 0.21],
    ['2026-09-10', 1613.17, 1, 0.21],
    ['2026-09-11', 1936.93, 3, 0.75],
    ['2026-09-14', 1638.28, 1, 0.21],
    ['2026-09-15', 2427.8, 1, 0.31],
    ['2026-09-16', 2132.11, 1, 0.28],
    ['2026-09-17', 1830.4, 1, 0.24],
    ['2026-09-18', 1742.64, 3, 0.68],
    ['2026-09-21', 1733.32, 1, 0.22],
    ['2026-09-22', 1877.47, 1, 0.24],
    ['2026-09-23', 1877.71, 1, 0.24],
    ['2026-09-24', 1877.95, 1, 0.24],
    ['2026-09-25', 1978.19, 3, 0.77],
    ['2026-09-28', 2022.46, 1, 0.26],
    ['2026-09-29', 2023.31, 1, 0.26],
    ['2026-09-30', 2023.57, 1, 0.26],
    ['2026-10-01', 2040.33, 1, 0.26],
    ['2026-10-02', 2040.59, 3, 0.79],
    ['2026-10-05', 2026.88, 1, 0.26],
    ['2026-10-06', 1881.64, 1, 0.24],
    ['2026-10-07', 1807.38, 1, 0.23],
    ['2026-10-08', 1946.11, 4, 1.01],
    ['2026-10-12', 2089.62, 1, 0.27],
    ['2026-10-13', 2196.39, 1, 0.28],
    ['2026-10-14', 2196.67, 1, 0.28],
    ['2026-10-15', 2954.69, 1, 0.38],
    ['2026-10-16', 2580.07, 3, 1],
];

// Feriado bancario observado en esos datos: el viernes 09/10/2026.
const HOLIDAYS = new Set(['2026-10-09']);

describe('interés de la cuenta flexible: pagos reales del banco', () => {
    it.each(BANK_PAYMENTS)('%s: saldo %s × %s día(s) = %s', (date, balance, days, bankAmount) => {
        const quote = quoteInterest(date, balance, 0.0466, 360, HOLIDAYS);
        expect(quote.days).toBe(days);
        expect(quote.amountCents).toBe(toCents(bankAmount));
    });

    it('suma exactamente lo mismo que el banco en los 36 pagos', () => {
        const calculated = BANK_PAYMENTS.reduce((sum, [date, balance]) => sum + quoteInterest(date, balance, 0.0466, 360, HOLIDAYS).amountCents, 0);
        const bank = BANK_PAYMENTS.reduce((sum, [, , , amount]) => sum + toCents(amount), 0);
        expect(calculated).toBe(bank);
        expect(calculated).toBe(1225);
    });

    it('reproduce los 36 pagos con 4,65 % y 4,67 % (el banco no publica la tasa) pero no con 4,60 % ni 4,70 %', () => {
        const matches = (rate: number) => BANK_PAYMENTS.filter(([date, balance, days, amount]) =>
            interestCents(toCents(balance), rate, 360, days) === toCents(amount)).length;
        expect(matches(0.0465)).toBe(36);
        expect(matches(0.0467)).toBe(36);
        expect(matches(0.046)).toBeLessThan(36);
        expect(matches(0.047)).toBeLessThan(36);
    });
});

describe('interestCents: redondeo al centavo, mitad hacia arriba', () => {
    it('redondea mitad hacia arriba justo en medio centavo, donde el punto flotante falla', () => {
        // 18 000 000 c (180 000 USD) × 0,0001 / 360 = 5 c exactos
        expect(interestCents(18_000_000, 0.0001, 360, 1)).toBe(5);
        // 1 800 000 c × 0,0001 / 360 = 0,5 c exactos -> sube a 1 (mitad hacia arriba)
        expect(interestCents(1_800_000, 0.0001, 360, 1)).toBe(1);
        // un centavo menos de saldo queda en 0,4999... c -> baja a 0
        expect(interestCents(1_799_999, 0.0001, 360, 1)).toBe(0);
        // fracciones muy pequeñas no generan nada
        expect(interestCents(100_000, 0.0001, 360, 1)).toBe(0);
    });

    it('no devuelve interés con saldo cero, negativo o días cero', () => {
        expect(interestCents(0, 0.0466, 360, 1)).toBe(0);
        expect(interestCents(-5000, 0.0466, 360, 1)).toBe(0);
        expect(interestCents(100000, 0.0466, 360, 0)).toBe(0);
    });

    it('la base 365 da menos interés que la 360 con la misma tasa', () => {
        expect(interestCents(100000, 0.0466, 365, 1)).toBeLessThanOrEqual(interestCents(100000, 0.0466, 360, 1));
    });
});

describe('calendario bancario', () => {
    it('lunes a jueves cubren 1 día; el viernes cubre 3 (viernes, sábado y domingo)', () => {
        const none = new Set<string>();
        expect(weekday('2026-10-19')).toBe(1); // lunes
        expect(daysCovered('2026-10-19', none)).toBe(1);
        expect(daysCovered('2026-10-22', none)).toBe(1);
        expect(weekday('2026-10-23')).toBe(5); // viernes
        expect(daysCovered('2026-10-23', none)).toBe(3);
    });

    it('un feriado entre semana alarga el pago: el jueves 08/10/2026 cubre 4 días', () => {
        expect(daysCovered('2026-10-08', HOLIDAYS)).toBe(4);
        expect(isBusinessDay('2026-10-09', HOLIDAYS)).toBe(false);
    });

    it('el fin de semana y los feriados no son días hábiles', () => {
        expect(isBusinessDay('2026-10-17', new Set())).toBe(false); // sábado
        expect(isBusinessDay('2026-10-18', new Set())).toBe(false); // domingo
        expect(isBusinessDay('2026-10-19', new Set())).toBe(true);
    });

    it('un viernes cuyo lunes siguiente es feriado cubre 4 días', () => {
        expect(daysCovered('2026-11-27', new Set(['2026-11-30']))).toBe(4);
    });

    it('dos feriados seguidos (2 y 3 de noviembre) alargan el pago del viernes 30/10 a 5 días', () => {
        const holidays = new Set(['2026-11-02', '2026-11-03']);
        expect(weekday('2026-10-30')).toBe(5);
        expect(daysCovered('2026-10-30', holidays)).toBe(5);
    });

    it('lista solo los días hábiles de un rango, en orden', () => {
        expect(businessDaysBetween('2026-10-16', '2026-10-20', new Set())).toEqual(['2026-10-16', '2026-10-19', '2026-10-20']);
        expect(businessDaysBetween('2026-10-08', '2026-10-12', HOLIDAYS)).toEqual(['2026-10-08', '2026-10-12']);
    });

    it('addDays cruza meses y años sin depender de la zona horaria', () => {
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    });

    it('falla con un mensaje claro si no hay ningún día hábil en dos semanas (tabla de feriados mal cargada)', () => {
        const all = new Set<string>();
        for (let i = 1; i <= 20; i++) all.add(addDays('2026-10-19', i));
        expect(() => daysCovered('2026-10-19', all)).toThrow(/feriados/);
    });
});

describe('formatRate', () => {
    it('muestra la tasa como porcentaje', () => {
        expect(formatRate(0.0466)).toMatch(/4[,.]66\s?%/);
    });
});

describe('tasa efectiva del tarifario -> nominal', () => {
    const matches = (rate: number, basis: number) => BANK_PAYMENTS.filter(([, balance, days, amount]) =>
        interestCents(toCents(balance), rate, basis, days) === toCents(amount)).length;

    it('4,75 % efectiva = 4,6496 % nominal con la fórmula mensual del Banco Central', () => {
        expect(nominalFromEffective(0.0475)).toBe(0.046496);
        expect(DEFAULT_ANNUAL_RATE).toBe(0.046496);
    });

    it('con esa nominal y base 360 se reproducen los 36 pagos reales y el mismo total', () => {
        const nominal = nominalFromEffective(0.0475);
        expect(matches(nominal, 360)).toBe(36);
        const total = BANK_PAYMENTS.reduce((sum, [d, b]) => sum + quoteInterest(d, b, nominal, 360, HOLIDAYS).amountCents, 0);
        expect(total).toBe(1225);
    });

    it('las demás conversiones posibles NO reproducen todos los pagos', () => {
        const nominal = nominalFromEffective(0.0475);
        const dailyCompound = Math.round(365 * (Math.pow(1.0475, 1 / 365) - 1) * 1e6) / 1e6;
        expect(matches(dailyCompound, 360)).toBe(33); // compuesta diaria
        expect(matches(0.0475, 365)).toBe(26); // la efectiva tratada como si fuera nominal
        expect(matches(nominal, 365)).toBe(24); // nominal mensual con base 365
        expect(matches(0.0475, 360)).toBe(8);
    });

    it('effectiveFromNominal es la inversa', () => {
        expect(effectiveFromNominal(0.046496)).toBeCloseTo(0.0475, 6);
        expect(nominalFromEffective(effectiveFromNominal(0.05))).toBeCloseTo(0.05, 5);
    });

    it('formatRate muestra los 4 decimales que importan (4,6496 %, no 4,65 %)', () => {
        expect(formatRate(0.046496)).toMatch(/4[,.]6496/);
    });
});
