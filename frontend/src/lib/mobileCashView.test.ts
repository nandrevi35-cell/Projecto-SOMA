import { describe, expect, it } from 'vitest';
import { buildCashView } from './mobileCashView';
import { buildDueSummary } from './memberPanel';
import { enrichAll, type RawCharge } from './memberFinance';

const config = {
  fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'step_cumulative', fineInitialPercentage: 10, fineDailyPercentageStep: 1 },
  loans: { enabled: true, interestRate: 5, maxAmount: 500, fineType: 'daily_simple', fineDailyPercentage: 2.5 },
};
const now = new Date('2026-11-24T17:00:00Z');
const due = (m: string) => `2026-${m}-16T04:59:59.999Z`;
const charge = (id: string, user: string, type: string, m: string, amount: number, paid = 0): RawCharge & { user_id: string } => ({
  id, user_id: user, type, amount, paid_amount: paid, fine_amount: 0, status: paid >= amount ? 'paid' : paid > 0 ? 'partial' : 'pending',
  due_date: due(m), period: `2026-${m}`,
});
const group = { id: 'g', name: 'Grupo 2026', slug: 'grupo-2026', cycleYear: 2026 };
const members = [
  { id: 'a', first_name: 'Ana', last_name: 'Zambrano', status: 'active' },
  { id: 'b', first_name: 'Beto', last_name: 'Alava', status: 'active' },
  { id: 'c', first_name: 'Carla', last_name: 'Bravo', status: 'suspended' },
  { id: 'd', first_name: 'Dario', last_name: 'Cedeño', status: 'active' },
];
const charges = [
  charge('a11', 'a', 'fee', '11', 20),
  charge('a12', 'a', 'fee', '12', 20),
  charge('b10', 'b', 'fee', '10', 20),
  charge('b11', 'b', 'fee', '11', 20, 5),
  charge('c12', 'c', 'fee', '12', 20),
  charge('d11', 'd', 'fee', '11', 20, 20),
  charge('dl', 'd', 'loan_capital', '12', 100),
];

describe('buildCashView', () => {
  const view = buildCashView({ group, config, members, charges, loans: [], now });

  it('gives each member exactly what their own panel shows', () => {
    for (const row of view.members) {
      const own = buildDueSummary(enrichAll(charges.filter((c) => c.user_id === row.id), config, now));
      expect(row.overdueTotal).toBe(own.overdueTotal);
      expect(row.total).toBe(own.total);
    }
  });

  it('puts overdue first (largest debt first), then upcoming, with full names', () => {
    expect(view.members.map((m) => m.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(view.members[0].name).toBe('Alava - Beto');
    expect(view.members.map((m) => m.state)).toEqual(['overdue', 'overdue', 'due', 'due']);
    expect(view.members[2].status).toBe('suspended');
  });

  it('adds up the totals and the loan still owed', () => {
    const overdue = view.members.filter((m) => m.state === 'overdue');
    expect(view.totals.overdueMembers).toBe(2);
    expect(view.totals.overdueTotal).toBeCloseTo(overdue.reduce((s, m) => s + m.overdueTotal, 0), 2);
    expect(view.totals.members).toBe(4);
    expect(view.members.find((m) => m.id === 'd')?.loanLeft).toBe(100);
  });
});
