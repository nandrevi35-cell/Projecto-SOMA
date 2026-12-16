import { describe, expect, it } from 'vitest';
import { buildMobilePersonalOverview, buildMobilePersonalStatement, buildMobileSomaFund } from './mobilePersonalView';
import type { Transaction } from '@/components/admin/personal/types';

const tx = (id: string, day: string, kind: 'income' | 'expense', amount: string, balance: string, extra: Partial<Transaction> = {}): Transaction =>
  ({ id, kind, amount, occurred_on: `${day}T00:00:00.000Z`, description: id, balance_after: balance, ...extra });

describe('estado de cuenta de Mis finanzas en la app', () => {
  it('agrupa por día con el saldo de cierre y resume el interés diario en una cifra', () => {
    const view = buildMobilePersonalStatement([
      tx('int-2', '2026-12-16', 'income', '0.15', '1000.30', { interest_accrual_id: 'a2' }),
      tx('super', '2026-12-15', 'expense', '50.00', '1000.15', { category_name: 'Comida' }),
      tx('int-1', '2026-12-15', 'income', '0.15', '1050.15', { interest_accrual_id: 'a1' }),
      tx('sueldo', '2026-12-01', 'income', '1050.00', '1050.00'),
    ]);
    expect(view.interest).toEqual({ total: 0.3, count: 2 });
    expect(view.days.map((d) => d.day)).toEqual(['2026-12-15', '2026-12-01']);
    expect(view.days[0]).toEqual({ day: '2026-12-15', closing: 1000.15, rows: [{ id: 'super', kind: 'expense', amount: 50, description: 'super', category: 'Comida', notes: null }] });
  });
  it('sin interés no inventa la línea', () => {
    expect(buildMobilePersonalStatement([tx('a', '2026-12-01', 'income', '10', '10')]).interest).toBeNull();
    expect(buildMobilePersonalStatement([]).days).toEqual([]);
  });
});

describe('Resumen y Fondos de SOMA de Mis finanzas en la app', () => {
  const dashboard = {
    month: '2026-12',
    profile: { first_name: 'Ana', last_name: 'Vera', opening_balance: '0', opening_balance_date: '2026-01-01' },
    interest: null,
    balance_history: [{ date: '2026-11-01', balance: '900.00' }, { date: '2026-12-15', balance: '1000.15' }],
    transactions: [
      tx('super', '2026-12-15', 'expense', '50.00', '1000.15', { category_id: 'c1', category_name: 'Comida' }),
      tx('bus', '2026-12-10', 'expense', '10.00', '1050.15', { category_id: 'c2', category_name: 'Transporte' }),
      tx('sueldo', '2026-12-01', 'income', '1060.15', '1060.15'),
    ],
    categories: [],
    linked_groups: [{ id: 'g1', name: 'Grupo 2026', capital_available: 500, soma_fund: 12.5 }],
    soma_fund_movements: [
      { id: 'f1', day: '2026-11-20', at: 'x', amount: 2.5, memberName: 'Vera - Ana', chargeType: 'fee', via: 'payment', groupId: 'g1', groupName: 'Grupo 2026', balanceAfter: 2.5 },
      { id: 'f2', day: '2026-12-03', at: 'x', amount: 10, memberName: null, chargeType: 'loan_interest', via: 'savings', groupId: 'g1', groupName: 'Grupo 2026', balanceAfter: 12.5 },
    ],
    obligations: [{ id: 'o1', kind: 'expense', frequency: 'monthly', amount: '30.00', description: 'Luz', due_on: '2026-12-10', active: true, reminder_due: true }],
    loans: [{ id: 'l1', borrower_name: 'Luis', original_amount: '100', outstanding_amount: '40.00', lent_on: '2026-10-01', reminder_due: true, payments: [] }],
    descriptions: [],
    plans: [{ id: 'p1', kind: 'expense', amount: '20.00', planned_on: '2026-12-20', description: 'Regalo', status: 'planned' }],
    summary: { income: '1060.15', expense: '60.00', loaned: '0', loan_recovered: '0', pending_expenses: '0', balance: 1512.65, personal_balance: 1000.15, linked_capital: 500, soma_fund: 12.5 },
  } as unknown as import('@/components/admin/personal/types').Dashboard;

  it('arma el total bajo gestión en tres partes, el mes y lo que pide atención', () => {
    const view = buildMobilePersonalOverview(dashboard, '2026-12-16');
    expect(view.hero.total).toBe(1512.65);
    expect(view.hero.withGroups).toBe(true);
    expect(view.hero.parts.map((p) => [p.key, p.value])).toEqual([['own', 1000.15], ['groups', 500], ['soma', 12.5]]);
    expect(view.hero.change).toBe(100.15);
    expect(view.groups).toEqual([{ id: 'g1', name: 'Grupo 2026', capital: 500, somaFund: 12.5 }]);
    expect(view.month).toMatchObject({ income: 1060.15, expense: 60, net: 1000.15 });
    expect(view.month.categories.map((c) => [c.name, c.amount, c.width])).toEqual([['Comida', 50, 1], ['Transporte', 10, 0.2]]);
    expect(view.payables).toEqual({ total: 50, count: 2 });
    expect(view.receivables).toEqual({ total: 40, count: 1 });
    expect(view.attention.map((a) => [a.kind, a.title])).toEqual([['payment', 'Luz'], ['loan', 'Luis']]);
    expect(view.interest).toBeNull();
  });

  it('los Fondos de SOMA llevan total, concepto y meses del más reciente al más antiguo', () => {
    const fund = buildMobileSomaFund(dashboard);
    expect(fund).toMatchObject({ total: 12.5, count: 2, withSavings: 10 });
    expect(fund.byConcept.map((c) => [c.label, c.amount])).toEqual([['Multa de préstamo', 10], ['Multa de cuota', 2.5]]);
    expect(fund.months.map((m) => [m.month, m.total])).toEqual([['2026-12', 10], ['2026-11', 2.5]]);
    expect(fund.months[0].rows[0]).toMatchObject({ concept: 'Multa de préstamo', viaSavings: true, balanceAfter: 12.5 });
  });
});
