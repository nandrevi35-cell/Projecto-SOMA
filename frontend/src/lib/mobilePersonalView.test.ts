import { describe, expect, it } from 'vitest';
import { buildMobilePersonalStatement } from './mobilePersonalView';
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
