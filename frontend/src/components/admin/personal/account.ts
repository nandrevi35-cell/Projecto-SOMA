// Estado de cuenta de TODA la cuenta del banco (gestión personal con grupos vinculados): los
// movimientos propios y los de la caja de cada grupo, con el saldo de la cuenta que dejó cada uno.
// El backend (`account-statement.ts`) ya ordena y acumula; acá solo se agrupa, filtra y resume.
// La multa que pasa de la caja de un grupo al Fondo SOMA va pegada debajo de su pago y no mueve el
// saldo (es un traspaso dentro de la misma cuenta).

import { fromCents, toCents } from "@/utils/money";
import type { BalancePoint } from "./statement";
import type { AccountRow, Transaction } from "./types";

export type GroupAccountRow = Extract<AccountRow, { source: "group" }>;

export type AccountItem =
  | { type: "personal"; id: string; day: string; transaction: Transaction }
  | { type: "group"; id: string; day: string; row: GroupAccountRow; attached: GroupAccountRow[] };

/**
 * Filas del mes listas para pintar: lo personal con el saldo de la CUENTA (no solo el propio) y lo
 * de los grupos con su multa pegada. Una fila personal cuyo movimiento no llegó se omite.
 */
export function accountItems(rows: AccountRow[], transactions: Transaction[]): AccountItem[] {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const items: AccountItem[] = [];
  const groupItems = new Map<string, Extract<AccountItem, { type: "group" }>>();
  for (const row of rows) {
    if (row.source === "personal") {
      const t = byId.get(row.transactionId);
      if (t) items.push({ type: "personal", id: row.id, day: row.day, transaction: { ...t, balance_after: String(row.balanceAfter) } });
      continue;
    }
    const parent = row.parentId ? groupItems.get(row.parentId) : undefined;
    if (parent) {
      parent.attached.push(row);
      continue;
    }
    const item = { type: "group" as const, id: row.id, day: row.day, row, attached: [] as GroupAccountRow[] };
    groupItems.set(row.id, item);
    items.push(item);
  }
  return items;
}

/** Días del estado de cuenta (más reciente primero) con el saldo con que cerró cada uno. */
export function accountDays(items: AccountItem[]) {
  const days: { day: string; items: AccountItem[]; closing: number }[] = [];
  for (const item of items) {
    const last = days.at(-1);
    if (last && last.day === item.day) last.items.push(item);
    else days.push({ day: item.day, items: [item], closing: itemBalance(item) });
  }
  return days;
}

const itemBalance = (item: AccountItem) => (item.type === "personal" ? Number(item.transaction.balance_after) : item.row.balanceAfter);

/** Lo que entró y salió de la cuenta en el mes: los traspasos al Fondo SOMA no cuentan. */
export function accountFlows(rows: AccountRow[]) {
  let inCents = 0;
  let outCents = 0;
  let groupsIn = 0;
  let groupsOut = 0;
  for (const row of rows) {
    if (row.source === "group" && row.transfer) continue;
    const cents = toCents(row.amount);
    if (cents >= 0) inCents += cents;
    else outCents -= cents;
    if (row.source === "group") {
      if (cents >= 0) groupsIn += cents;
      else groupsOut -= cents;
    }
  }
  return { income: fromCents(inCents), expense: fromCents(outCents), groupsIncome: fromCents(groupsIn), groupsExpense: fromCents(groupsOut) };
}

/** Lo que pasó de la caja de los grupos al Fondo SOMA en el mes. */
export function accountSomaFines(rows: AccountRow[]) {
  return fromCents(rows.reduce((sum, row) => sum + (row.source === "group" && row.transfer ? -toCents(row.amount) : 0), 0));
}

/** Saldo de la cuenta al cierre de cada día del mes, desde el saldo con que empezó (gráfica). */
export function accountBalanceSeries(items: AccountItem[], month: string, monthStart: number): BalancePoint[] {
  const points: BalancePoint[] = [{ date: `${month}-01`, balance: monthStart }];
  for (const d of accountDays(items).reverse()) points.push({ date: d.day, balance: d.closing });
  return points;
}

/** Neto de cada día (para el detalle de la gráfica), sin los traspasos al Fondo SOMA. */
export function accountNetByDay(rows: AccountRow[]) {
  const net = new Map<string, number>();
  for (const row of rows) {
    if (row.source === "group" && row.transfer) continue;
    net.set(row.day, fromCents(toCents(net.get(row.day) ?? 0) + toCents(row.amount)));
  }
  return net;
}

/**
 * Últimos movimientos de la cuenta para el Resumen: el interés diario no tapa lo demás (se junta
 * en una línea con su total y cuántos días suma, como `recentWithoutInterest`).
 */
export function recentAccountItems(items: AccountItem[], limit = 6) {
  const isInterest = (item: AccountItem) => item.type === "personal" && Boolean(item.transaction.interest_accrual_id);
  const interest = items.filter(isInterest);
  const interestCents = interest.reduce((sum, item) => sum + (item.type === "personal" ? toCents(item.transaction.amount) : 0), 0);
  return {
    items: items.filter((item) => !isInterest(item)).slice(0, limit),
    interest: interest.length ? { total: fromCents(interestCents), count: interest.length } : null,
  };
}
