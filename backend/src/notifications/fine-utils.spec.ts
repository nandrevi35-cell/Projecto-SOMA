import {
    computeFineBase,
    getFineConfig,
    ecuadorEndOfDayUTC,
    checkOverdue,
    calculateDaysOverdue,
    calculateFineFromDays,
} from './fine-utils';

// fine-utils es la copia backend de la matemática de multa/mora (espejo de
// frontend/src/utils/financialUtils.ts). Extra respecto del frontend: computeFineBase y
// ecuadorEndOfDayUTC. La lógica de fecha usa hora de Ecuador (UTC-5), no la del proceso.

describe('getFineConfig', () => {
    const cfg = {
        fees: { fineType: 'fixed', fineAmount: 2 },
        agasajo: { fineType: 'none' },
        loans: { fineType: 'percentage_fixed', finePercentage: 10 },
        extraActivity: { fineType: 'daily_simple', fineDailyPercentage: 1 },
    };
    it('una multa congelada (type=fine) nunca genera multa sobre sí misma', () => {
        expect(getFineConfig('fine', cfg).fineType).toBe('none');
    });
    it('enruta loan_interest / prestamo a la config de préstamos', () => {
        expect(getFineConfig('loan_interest', cfg).fineType).toBe('percentage_fixed');
        expect(getFineConfig('prestamo', cfg).fineType).toBe('percentage_fixed');
    });
    it('extra_activity y default a fees', () => {
        expect(getFineConfig('extra_activity', cfg).fineType).toBe('daily_simple');
        expect(getFineConfig('fee', cfg).fineType).toBe('fixed');
    });
});

describe('computeFineBase', () => {
    it('loan_payment con préstamo -> interés teórico (monto × tasa)', () => {
        const base = computeFineBase({ type: 'loan_payment', amount: 180 }, { amount: 600, interest_rate: 5 });
        expect(base).toBe(30); // 600 × 5%
    });
    it('otros tipos -> saldo pendiente (amount - (paid - fine))', () => {
        // paid_amount puede ser solo multa preservada; se resta fine_amount.
        expect(computeFineBase({ type: 'fee', amount: 20, paid_amount: 5, fine_amount: 0 })).toBe(15);
        expect(computeFineBase({ type: 'fee', amount: 20, paid_amount: 2, fine_amount: 2 })).toBe(20);
    });
});

describe('ecuadorEndOfDayUTC', () => {
    it('fin del día 15 en Ecuador = 04:59:59.999Z del día 16 (UTC)', () => {
        const d = ecuadorEndOfDayUTC(2026, 5, 15); // junio (month0=5), día 15
        expect(d.toISOString()).toBe('2026-06-16T04:59:59.999Z');
    });
});

describe('checkOverdue (hora de Ecuador)', () => {
    const due = '2026-06-15T12:00:00Z'; // día 15 en Ecuador
    it('adminFee, fine y loan_capital nunca vencen', () => {
        const later = new Date('2026-09-01T12:00:00Z');
        expect(checkOverdue({ type: 'adminFee', status: 'pending', due_date: due }, later)).toBe(false);
        expect(checkOverdue({ type: 'fine', status: 'pending', due_date: due }, later)).toBe(false);
        expect(checkOverdue({ type: 'loan_capital', status: 'pending', due_date: due }, later)).toBe(false);
    });
    it('un cargo pagado no está vencido', () => {
        expect(checkOverdue({ type: 'fee', status: 'paid', due_date: due }, new Date('2026-07-01T12:00:00Z'))).toBe(false);
    });
    it('pago a las 9pm Ecuador del día de vencimiento NO está vencido', () => {
        // 9pm Ecuador del 15 = 16 02:00 UTC -> sigue siendo día 15 en Ecuador
        expect(checkOverdue({ type: 'fee', status: 'pending', due_date: due }, new Date('2026-06-16T02:00:00Z'))).toBe(false);
    });
    it('a la 1am Ecuador del día siguiente SÍ está vencido', () => {
        // 1am Ecuador del 16 = 16 06:00 UTC -> ya es día 16 en Ecuador
        expect(checkOverdue({ type: 'fee', status: 'pending', due_date: due }, new Date('2026-06-16T06:00:00Z'))).toBe(true);
    });
});

describe('calculateDaysOverdue', () => {
    it('cuenta días calendario en hora de Ecuador', () => {
        expect(calculateDaysOverdue(new Date('2026-06-15T12:00:00Z'), new Date('2026-06-20T12:00:00Z'))).toBe(5);
    });
    it('0 si aún no vence', () => {
        expect(calculateDaysOverdue(new Date('2026-06-15T12:00:00Z'), new Date('2026-06-15T12:00:00Z'))).toBe(0);
    });
});

describe('calculateFineFromDays (todos los tipos)', () => {
    it('fixed', () => {
        expect(calculateFineFromDays(100, 10, { fineType: 'fixed', fineAmount: 3 })).toBe(3);
    });
    it('percentage_fixed', () => {
        expect(calculateFineFromDays(100, 10, { fineType: 'percentage_fixed', finePercentage: 10 })).toBeCloseTo(10, 5);
    });
    it('daily_simple = base × %diario × días', () => {
        expect(calculateFineFromDays(100, 10, { fineType: 'daily_simple', fineDailyPercentage: 1 })).toBeCloseTo(10, 5);
    });
    it('step_cumulative = inicial + (días-1) × diario', () => {
        // 100×5% + 100×1%×9 = 5 + 9 = 14
        expect(calculateFineFromDays(100, 10, { fineType: 'step_cumulative', fineInitialPercentage: 5, fineDailyPercentageStep: 1 })).toBeCloseTo(14, 5);
    });
    it('0 días o none -> 0', () => {
        expect(calculateFineFromDays(100, 0, { fineType: 'fixed', fineAmount: 3 })).toBe(0);
        expect(calculateFineFromDays(100, 10, { fineType: 'none' })).toBe(0);
    });
});
