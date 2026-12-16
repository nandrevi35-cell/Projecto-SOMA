import { recentWithoutInterest, statementDays } from '@/components/admin/personal/statement';
import type { Transaction } from '@/components/admin/personal/types';

export type MobileStatementRow = { id: string; kind: 'income' | 'expense'; amount: number; description: string; category: string | null; notes: string | null };
export type MobileStatementDay = { day: string; closing: number | null; rows: MobileStatementRow[] };
export type MobilePersonalStatement = { days: MobileStatementDay[]; interest: { total: number; count: number } | null };

/**
 * Estado de cuenta del mes para «Mis finanzas» en la app, con las mismas funciones puras de la
 * web (statement.ts): días del más reciente al más antiguo con el saldo con que cerró cada uno
 * (calculado por el backend), y el interés diario del banco resumido en una sola cifra, como en
 * el Resumen de la web. El teléfono solo dibuja (docs/app-nativa.md).
 */
export function buildMobilePersonalStatement(transactions: Transaction[]): MobilePersonalStatement {
  const days = statementDays(transactions)
    .map((day) => ({
      day: day.day,
      closing: day.closing,
      rows: day.rows
        .filter((t) => !t.interest_accrual_id)
        .map((t) => ({ id: t.id, kind: t.kind, amount: Number(t.amount), description: t.description, category: t.category_name ?? null, notes: t.notes ?? null })),
    }))
    .filter((day) => day.rows.length > 0);
  return { days, interest: recentWithoutInterest(transactions, 0).interest };
}
