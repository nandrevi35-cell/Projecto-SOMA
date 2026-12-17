// Estado de cuenta de la gestión personal, como el del banco: cada movimiento con el saldo que
// dejó. Los saldos los calcula el backend (suma exacta en NUMERIC sobre todo el historial); acá
// solo se agrupan y se resumen. Todo en centavos enteros, con `money.ts`.

import { fromCents, toCents } from "@/utils/money";
import type { MovementKind, Transaction } from "./types";

export interface BalancePoint {
  date: string;
  balance: number;
}

/** Retirar o depositar efectivo (docs/efectivo.md): mueve dinero entre cuentas, no es ingreso ni gasto. */
export const isTransfer = (t: Transaction) => Boolean(t.transfer_id);

/** La cuenta del movimiento: el banco salvo que diga efectivo. */
export const accountOf = (t: Transaction) => (t.account === "cash" ? "cash" : "bank");

/** Movimiento que es "dinero propio" (sin interés, préstamos, abonos ni traspasos, que tienen su lugar aparte). */
export const isOwnMovement = (t: Transaction) => !t.interest_accrual_id && !t.loan_id && !t.repayment_loan_id && !isTransfer(t);

export const signedAmount = (t: Transaction) => (t.kind === "income" ? 1 : -1) * Number(t.amount);

/**
 * Días del estado de cuenta, del más reciente al más antiguo. `closing` es el saldo con el que
 * terminó el día (el del primer movimiento listado, que es el último que ocurrió ese día).
 */
export function statementDays(transactions: Transaction[]) {
  const days: { day: string; rows: Transaction[]; closing: number | null; net: number }[] = [];
  for (const t of transactions) {
    const day = t.occurred_on.slice(0, 10);
    let entry = days.at(-1);
    if (!entry || entry.day !== day) {
      entry = { day, rows: [], closing: t.balance_after == null ? null : Number(t.balance_after), net: 0 };
      days.push(entry);
    }
    entry.rows.push(t);
    entry.net = fromCents(toCents(entry.net) + toCents(signedAmount(t)));
  }
  return days;
}

/** Entradas y salidas del mes, en positivo. */
export function monthFlows(transactions: Transaction[]) {
  let inCents = 0;
  let outCents = 0;
  for (const t of transactions) {
    if (t.kind === "income") inCents += toCents(t.amount);
    else outCents += toCents(t.amount);
  }
  return { income: fromCents(inCents), expense: fromCents(outCents) };
}

/**
 * Saldo al cierre de cada día del mes, para la gráfica del estado de cuenta: arranca con el saldo
 * del inicio del mes y cada día con movimientos queda en su saldo de cierre.
 */
export function monthBalanceSeries(transactions: Transaction[], month: string, monthStart: number): BalancePoint[] {
  const points: BalancePoint[] = [{ date: `${month}-01`, balance: monthStart }];
  const days = statementDays(transactions).reverse();
  for (const d of days) if (d.closing != null) points.push({ date: d.day, balance: d.closing });
  return points;
}

/** Normaliza la historia del saldo que manda el backend (strings de NUMERIC → número). */
export function balanceHistory(rows: { date: string; balance: string | number }[] | undefined): BalancePoint[] {
  return (rows ?? []).map((r) => ({ date: r.date.slice(0, 10), balance: Number(r.balance) }));
}

export interface CategorySlice {
  key: string;
  name: string;
  color: string;
  amount: number;
  share: number;
}

/** Clave de la categoría de un movimiento ("none" = sin categoría), la misma en filtros y totales. */
export const categoryKey = (t: Transaction) => t.category_id || "none";

/**
 * Si un movimiento es un gasto o un ingreso «propio» (los filtros Gastos e Ingresos): fuera quedan
 * el interés diario y los préstamos a otros (entregas y abonos), que tienen su propio filtro.
 */
export const ownFlow = (t: Transaction): MovementKind | null => (isOwnMovement(t) ? t.kind : null);

export interface FlowBreakdown {
  kind: MovementKind;
  total: number;
  count: number;
  /** De mayor a menor; `share` es la parte del total y `count` cuántos movimientos. */
  categories: (CategorySlice & { count: number })[];
  /** Lo que también entró o salió en el mes pero no es propio (interés, préstamos): se aclara aparte. */
  others: number;
}

/**
 * El detalle de los gastos (o ingresos) del mes: total, cuántos y por categoría. Es la cuenta de los
 * filtros Gastos/Ingresos de Movimientos y de «¿En qué se fue?» del Resumen (y de la app).
 */
export function flowBreakdown(transactions: Transaction[], kind: MovementKind): FlowBreakdown {
  const map = new Map<string, { name: string; color: string; cents: number; count: number }>();
  let othersCents = 0;
  for (const t of transactions) {
    if (t.kind !== kind || isTransfer(t)) continue;
    if (!isOwnMovement(t)) {
      othersCents += toCents(t.amount);
      continue;
    }
    const key = categoryKey(t);
    const entry = map.get(key) ?? { name: t.category_name || "Sin categoría", color: t.category_color || "#94a3b8", cents: 0, count: 0 };
    entry.cents += toCents(t.amount);
    entry.count += 1;
    map.set(key, entry);
  }
  const totalCents = [...map.values()].reduce((sum, e) => sum + e.cents, 0);
  const categories = [...map.entries()]
    .map(([key, e]) => ({ key, name: e.name, color: e.color, amount: fromCents(e.cents), share: totalCents ? e.cents / totalCents : 0, count: e.count }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  return {
    kind,
    total: fromCents(totalCents),
    count: categories.reduce((sum, c) => sum + c.count, 0),
    categories,
    others: fromCents(othersCents),
  };
}

/**
 * En qué se fue el dinero del mes: gastos propios por categoría, de mayor a menor. Quedan fuera
 * los préstamos entregados (no son gasto: es dinero que vuelve) y los movimientos sin categoría
 * van a "Sin categoría".
 */
export function expensesByCategory(transactions: Transaction[]): { total: number; slices: CategorySlice[] } {
  const { total, categories } = flowBreakdown(transactions, "expense");
  return { total, slices: categories.map((c) => ({ key: c.key, name: c.name, color: c.color, amount: c.amount, share: c.share })) };
}

/**
 * Movimientos recientes para el Resumen sin que el interés diario los tape: el interés se junta en
 * una sola línea con su total y cuántos días suma.
 */
export function recentWithoutInterest(transactions: Transaction[], limit = 6) {
  const interest = transactions.filter((t) => t.interest_accrual_id);
  const interestCents = interest.reduce((sum, t) => sum + toCents(t.amount), 0);
  return {
    rows: transactions.filter((t) => !t.interest_accrual_id).slice(0, limit),
    interest: interest.length ? { total: fromCents(interestCents), count: interest.length } : null,
  };
}

/** Historial de interés agrupado por mes (más reciente primero), con el total acreditado de cada mes. */
export function accrualMonths<T extends { accrualOn: string; recordedAmount: number; computedAmount: number }>(accruals: T[]) {
  const groups: { month: string; items: T[]; total: number }[] = [];
  for (const a of accruals) {
    const month = a.accrualOn.slice(0, 7);
    let group = groups.find((g) => g.month === month);
    if (!group) { group = { month, items: [], total: 0 }; groups.push(group); }
    group.items.push(a);
    group.total = fromCents(toCents(group.total) + toCents(a.recordedAmount || a.computedAmount));
  }
  return groups.sort((a, b) => b.month.localeCompare(a.month));
}
