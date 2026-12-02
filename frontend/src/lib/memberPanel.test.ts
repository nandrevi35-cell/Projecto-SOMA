import { describe, it, expect } from 'vitest';
import { enrichAll, buildLoanViews, type RawCharge } from './memberFinance';
import { buildDueSummary, buildPaidHistory, buildYearMonths, summarizeLoan, buildGroupRules, describeFineRule, ecuadorDay, longDay } from './memberPanel';

// Caso real (datos de prueba locales): socio con préstamo de $500 a 5 cuotas, al día hasta
// octubre y con la cuota de noviembre atrasada 9 días (24 nov 2026).
const config = {
  fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'step_cumulative', fineInitialPercentage: 10, fineDailyPercentageStep: 1 },
  loans: { enabled: true, interestRate: 5, maxAmount: 500, fineType: 'daily_simple', fineDailyPercentage: 2.5 },
  agasajo: { enabled: true, amount: 60, months: 6, fineType: 'none' },
  adminFee: { enabled: true, amount: 1 },
};
const now = new Date('2026-11-24T17:00:00Z');
const due = (m: string) => `2026-${m}-16T04:59:59.999Z`; // 15 a las 23:59 Ecuador
const paid = (id: string, type: string, m: string, amount: number, loan?: string): RawCharge => ({
  id, type, amount, paid_amount: amount, fine_amount: 0, status: 'paid', due_date: due(m), period: `2026-${m}`, paid_at: `2026-${m}-10T14:30:00Z`, loan_id: loan ?? null,
});
const open = (id: string, type: string, m: string, amount: number, loan?: string): RawCharge => ({
  id, type, amount, paid_amount: 0, fine_amount: 0, status: 'pending', due_date: due(m), period: `2026-${m}`, loan_id: loan ?? null,
});
const raw: RawCharge[] = [
  paid('ag', 'agasajo', '01', 60), paid('f01', 'fee', '01', 20), paid('a01', 'adminFee', '01', 1),
  paid('f10', 'fee', '10', 20), paid('a10', 'adminFee', '10', 1), paid('c10', 'loan_capital', '10', 100, 'L1'), paid('i10', 'loan_interest', '10', 25, 'L1'),
  open('f11', 'fee', '11', 20), open('a11', 'adminFee', '11', 1), open('c11', 'loan_capital', '11', 100, 'L1'), open('i11', 'loan_interest', '11', 25, 'L1'),
  open('f12', 'fee', '12', 20), open('a12', 'adminFee', '12', 1), open('c12', 'loan_capital', '12', 100, 'L1'), open('i12', 'loan_interest', '12', 25, 'L1'),
];
const loan = { id: 'L1', amount: 500, original_amount: 500, interest_rate: 5, term_months: 5, status: 'active' };
const charges = enrichAll(raw, config, now, [loan]);

describe('buildDueSummary', () => {
  const s = buildDueSummary(charges);
  it('suma todo lo atrasado con sus multas, no solo el primer cargo', () => {
    expect(s.overdueCount).toBe(4);
    expect(s.overdueFines).toBe(9.23);        // 3,60 de la cuota + 5,63 del interés
    expect(s.overdueTotal).toBe(155.23);
    expect(s.overdueSince).toBe('2026-11-15');
  });
  it('separa el próximo vencimiento y el total pendiente', () => {
    expect(s.next).toEqual({ dueDay: '2026-12-15', total: 146, count: 4 });
    expect(s.total).toBe(301.23);
    expect(s.groups.map((g) => g.key)).toEqual(['overdue', '2026-12-15']);
  });
  it('ordena el capital primero dentro de cada grupo', () => {
    expect(s.groups[0].lines[0].concept).toBe('capital');
  });
  it('sin deudas no hay grupos', () => {
    const none = buildDueSummary(enrichAll([paid('x', 'fee', '01', 20)], config, now));
    expect(none.total).toBe(0);
    expect(none.next).toBeNull();
    expect(none.groups).toEqual([]);
  });
});

describe('buildPaidHistory', () => {
  it('agrupa por día de pago, del más reciente al más antiguo', () => {
    const h = buildPaidHistory(charges);
    expect(h.map((g) => g.day)).toEqual(['2026-10-10', '2026-01-10']);
    expect(h[0].total).toBe(146);
    expect(h[1].total).toBe(81);
  });
  it('un abono parcial sin fecha cae en su periodo y suma la multa cobrada', () => {
    const partial: RawCharge = { id: 'p', type: 'fee', amount: 20, paid_amount: 12, fine_amount: 2, status: 'partial', due_date: due('09'), period: '2026-09' };
    const h = buildPaidHistory(enrichAll([partial], config, now));
    expect(h[0]).toMatchObject({ day: null, total: 12, period: '2026-09' });
    expect(h[0].lines[0]).toMatchObject({ amount: 10, fine: 2, partial: true });
  });
});

describe('buildYearMonths', () => {
  const months = buildYearMonths(charges, 2026);
  it('marca cada mes con su peor estado', () => {
    expect(months[0].state).toBe('paid');
    expect(months[1].state).toBe('none');
    expect(months[10].state).toBe('overdue');
    expect(months[11].state).toBe('upcoming');
  });
  it('el pendiente del mes incluye la multa viva', () => {
    expect(months[10].pending).toBe(155.23);
    expect(months[11].pending).toBe(146);
  });
});

describe('summarizeLoan', () => {
  it('separa el capital pendiente del interés (antes se mostraba "Falta" con ambos)', () => {
    const [view] = buildLoanViews([loan], charges);
    const s = summarizeLoan(view);
    expect(s.capitalLeft).toBe(200);
    expect(s.interestLeft).toBe(50);
    expect(s.installmentsLeft).toBe(2);
    expect(s.overdueInstallments).toBe(1);
    expect(s.nextInstallment?.period).toBe('2026-11');
  });
});

describe('reglas del grupo', () => {
  it('describe cada tipo de multa en palabras', () => {
    expect(describeFineRule({ fineType: 'step_cumulative', fineInitialPercentage: 10, fineDailyPercentageStep: 1 }))
      .toBe('10 % del valor el primer día de atraso y 1 % más por cada día siguiente.');
    expect(describeFineRule({ fineType: 'daily_simple', fineDailyPercentage: 2.5 }, 'del interés')).toBe('2,5 % del interés por cada día de atraso.');
    expect(describeFineRule({ fineType: 'fixed', fineAmount: 2 })).toBe('$2 de multa si te atrasas.');
    expect(describeFineRule({ fineType: 'none' })).toBe('Sin multa por atraso.');
  });
  it('solo incluye los módulos activos', () => {
    const rules = buildGroupRules(config);
    expect(rules.map((r) => r.key)).toEqual(['fees', 'agasajo', 'adminFee', 'loans']);
    expect(rules[0].badge).toBe('$20');
    expect(rules[1].text).toContain('hasta junio');
    expect(rules[3].badge).toBe('5 %');
    expect(buildGroupRules({ fees: { enabled: false } })).toEqual([]);
  });
  it('explica el límite de meses con atraso solo cuando el grupo lo tiene', () => {
    expect(buildGroupRules(config, 3).at(-1)).toMatchObject({ key: 'failedMonths', badge: '3' });
    expect(buildGroupRules(config, 3).at(-1)?.text).toContain('Al sumar 3 meses con atraso');
    expect(buildGroupRules(config, 0).some((r) => r.key === 'failedMonths')).toBe(false);
  });
  it('avisa cuando el grupo no cobra cuota en diciembre', () => {
    expect(rulesText({ ...config.fees, skipDecember: true })).toContain('En diciembre no hay cuota.');
    expect(rulesText(config.fees)).not.toContain('diciembre');
  });
});

function rulesText(fees: Record<string, unknown>): string {
  return buildGroupRules({ fees }).find((r) => r.key === 'fees')?.text || '';
}

describe('fechas en Ecuador', () => {
  it('un vencimiento a las 23:59 de Ecuador sigue siendo ese día', () => {
    expect(ecuadorDay('2026-11-16T04:59:59.999Z')).toBe('2026-11-15');
    expect(longDay('2026-12-15', '2026-11-24')).toBe('15 de diciembre');
    expect(longDay('2027-01-15', '2026-11-24')).toBe('15 de enero de 2027');
  });
});
