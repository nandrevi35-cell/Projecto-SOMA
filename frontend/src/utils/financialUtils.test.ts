import { describe, it, expect } from 'vitest';
import {
  computeLoanSplit,
  getFineConfig,
  checkOverdue,
  calculateDaysOverdue,
  calculateFine,
} from './financialUtils';

// Estas funciones deben coincidir con backend/src/notifications/fine-utils.ts. Si
// divergen, el miembro ve multas/saldos distintos de los que el backend cobra.

describe('computeLoanSplit', () => {
  it('reparte capital plano e interés fijo sobre el monto', () => {
    // $600, 5% mensual, 4 meses -> capital 150/mes, interés 30/mes
    const s = computeLoanSplit({ amount: 600, interest_rate: 5, term_months: 4 });
    expect(s.capitalPerMonth).toBe(150);
    expect(s.interestPerMonth).toBe(30);
    expect(s.totalPerMonth).toBe(180);
  });
  it('evita división por cero con plazo 0 (usa 1)', () => {
    const s = computeLoanSplit({ amount: 100, interest_rate: 10, term_months: 0 });
    expect(s.capitalPerMonth).toBe(100);
  });
});

describe('getFineConfig', () => {
  const cfg = { fees: { fineType: 'fixed', fineAmount: 2 }, agasajo: { fineType: 'none' }, loans: { fineType: 'percentage_fixed', finePercentage: 10 } };
  it('una multa congelada (type=fine) nunca genera multa sobre sí misma', () => {
    expect(getFineConfig('fine', cfg).fineType).toBe('none');
  });
  it('enruta loan_interest / prestamo a la config de préstamos', () => {
    expect(getFineConfig('loan_interest', cfg).fineType).toBe('percentage_fixed');
    expect(getFineConfig('prestamo', cfg).fineType).toBe('percentage_fixed');
  });
  it('cae a fees para tipos desconocidos', () => {
    expect(getFineConfig('fee', cfg).fineType).toBe('fixed');
  });
});

describe('checkOverdue', () => {
  const due = '2026-07-15T04:59:59.000Z'; // fin del 15 en Ecuador
  it('no vencido si el estado es paid', () => {
    expect(checkOverdue({ type: 'fee', status: 'paid', due_date: due } as any, new Date('2026-08-01T12:00:00Z'))).toBe(false);
  });
  it('adminFee, fine y loan_capital nunca vencen (no generan multa)', () => {
    const later = new Date('2026-09-01T12:00:00Z');
    expect(checkOverdue({ type: 'adminFee', status: 'pending', due_date: due } as any, later)).toBe(false);
    expect(checkOverdue({ type: 'fine', status: 'pending', due_date: due } as any, later)).toBe(false);
    expect(checkOverdue({ type: 'loan_capital', status: 'pending', due_date: due } as any, later)).toBe(false);
  });
  it('un fee pendiente sí vence pasada la fecha', () => {
    expect(checkOverdue({ type: 'fee', status: 'pending', due_date: due } as any, new Date('2026-07-20T12:00:00Z'))).toBe(true);
  });
});

describe('calculateDaysOverdue', () => {
  it('0 días si aún no vence', () => {
    expect(calculateDaysOverdue(new Date('2026-07-15T04:59:59Z'), new Date('2026-07-15T04:00:00Z'))).toBe(0);
  });
  it('cuenta días calendario en hora de Ecuador', () => {
    // vence el 15, hoy es el 20 (Ecuador) -> 5 días
    expect(calculateDaysOverdue(new Date('2026-07-15T20:00:00Z'), new Date('2026-07-20T20:00:00Z'))).toBe(5);
  });
});

describe('calculateFine (todos los tipos)', () => {
  const due = new Date('2026-07-15T20:00:00Z');
  const now = new Date('2026-07-25T20:00:00Z'); // 10 días de atraso
  it('fixed: monto fijo sin importar los días', () => {
    expect(calculateFine(100, due, 'fee', { fees: { fineType: 'fixed', fineAmount: 3 } }, now)).toBe(3);
  });
  it('percentage_fixed: porcentaje del monto', () => {
    expect(calculateFine(100, due, 'fee', { fees: { fineType: 'percentage_fixed', finePercentage: 10 } }, now)).toBeCloseTo(10, 5);
  });
  it('daily_simple: porcentaje diario × días', () => {
    // 100 × 1% × 10 días = 10
    expect(calculateFine(100, due, 'fee', { fees: { fineType: 'daily_simple', fineDailyPercentage: 1 } }, now)).toBeCloseTo(10, 5);
  });
  it('step_cumulative: inicial + (días-1) × diario', () => {
    // 100 × 5% inicial + 100 × 1% × 9 = 5 + 9 = 14
    const fine = calculateFine(100, due, 'fee', { fees: { fineType: 'step_cumulative', fineInitialPercentage: 5, fineDailyPercentageStep: 1 } }, now);
    expect(fine).toBeCloseTo(14, 5);
  });
  it('devuelve 0 si no está vencido', () => {
    expect(calculateFine(100, due, 'fee', { fees: { fineType: 'fixed', fineAmount: 3 } }, new Date('2026-07-10T20:00:00Z'))).toBe(0);
  });
});
