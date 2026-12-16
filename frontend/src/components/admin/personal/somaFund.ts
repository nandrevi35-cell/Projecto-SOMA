// Fondos de SOMA en la gestión personal (docs/multas-al-fondo-soma.md): agrupa las multas que
// llegan del backend (ya con su saldo) para la gráfica, los totales y la lista por mes.

import { fromCents, toCents } from "@/utils/money";
import type { SomaFundMovement } from "./types";

/** De qué era la multa, en palabras del administrador. */
export function somaFineConcept(m: Pick<SomaFundMovement, "chargeType">): string {
  switch (m.chargeType) {
    case "fee": return "Multa de cuota";
    case "agasajo": return "Multa de agasajo";
    case "loan_interest":
    case "loan_payment": return "Multa de préstamo";
    case "extra_activity": return "Multa de actividad";
    case "fine": return "Multa fijada al suspender";
    default: return "Multa";
  }
}

/** Saldo del fondo al cierre de cada día con multas, arrancando en 0 el día anterior a la primera. */
export function somaFundSeries(movements: SomaFundMovement[]) {
  const points: { date: string; balance: number }[] = [];
  for (const m of movements) {
    const last = points.at(-1);
    if (last && last.date === m.day) last.balance = m.balanceAfter;
    else points.push({ date: m.day, balance: m.balanceAfter });
  }
  if (points.length) {
    const first = new Date(`${points[0].date}T12:00:00Z`);
    first.setUTCDate(first.getUTCDate() - 1);
    points.unshift({ date: first.toISOString().slice(0, 10), balance: 0 });
  }
  return points;
}

/** Total por grupo y por concepto, de mayor a menor, en centavos. */
export function somaFundTotals(movements: SomaFundMovement[]) {
  const by = (key: (m: SomaFundMovement) => string) => {
    const map = new Map<string, number>();
    for (const m of movements) map.set(key(m), (map.get(key(m)) ?? 0) + toCents(m.amount));
    return [...map.entries()].map(([label, cents]) => ({ label, amount: fromCents(cents) })).sort((a, b) => b.amount - a.amount);
  };
  return {
    total: fromCents(movements.reduce((sum, m) => sum + toCents(m.amount), 0)),
    count: movements.length,
    byGroup: by((m) => m.groupName),
    byConcept: by(somaFineConcept),
    withSavings: fromCents(movements.filter((m) => m.via === "savings").reduce((sum, m) => sum + toCents(m.amount), 0)),
  };
}

/** Lista por mes, del más reciente al más antiguo (como la app del banco). */
export function somaFundMonths(movements: SomaFundMovement[]) {
  const months: { month: string; total: number; rows: SomaFundMovement[] }[] = [];
  for (const m of [...movements].reverse()) {
    const month = m.day.slice(0, 7);
    const last = months.at(-1);
    if (last && last.month === month) {
      last.rows.push(m);
      last.total = fromCents(toCents(last.total) + toCents(m.amount));
    } else {
      months.push({ month, total: m.amount, rows: [m] });
    }
  }
  return months;
}
