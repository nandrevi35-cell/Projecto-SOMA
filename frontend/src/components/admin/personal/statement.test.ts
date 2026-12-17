import { describe, expect, it } from "vitest";
import { accrualMonths, expensesByCategory, flowBreakdown, monthBalanceSeries, monthFlows, ownFlow, recentWithoutInterest, statementDays } from "./statement";
import type { Transaction } from "./types";

// Como llegan del backend: del más reciente al más antiguo, con el saldo que dejó cada uno.
const tx = (id: string, kind: "income" | "expense", amount: string, day: string, balance: string, extra: Partial<Transaction> = {}): Transaction =>
  ({ id, kind, amount, occurred_on: `${day}T05:00:00.000Z`, description: id, balance_after: balance, ...extra });

const december = [
  tx("mercado", "expense", "47.90", "2026-12-03", "5461.61", { category_id: "food", category_name: "Alimentación", category_color: "#ef4444" }),
  tx("interes", "income", "0.71", "2026-12-02", "5509.51", { interest_accrual_id: "a1" }),
  tx("arriendo", "expense", "320.00", "2026-12-02", "5508.80", { category_id: "home", category_name: "Hogar" }),
  tx("prestamo", "expense", "100.00", "2026-12-01", "5828.80", { loan_id: "l1" }),
  tx("sueldo", "income", "950.00", "2026-12-01", "5928.80"),
  tx("pan", "expense", "0.10", "2026-12-01", "4978.80", { category_id: "food", category_name: "Alimentación" }),
  tx("leche", "expense", "0.20", "2026-12-01", "4978.90", { category_id: "food", category_name: "Alimentación" }),
];

describe("estado de cuenta", () => {
  it("agrupa por día y toma como cierre el saldo del último movimiento del día", () => {
    const days = statementDays(december);
    expect(days.map((d) => [d.day, d.closing, d.rows.length])).toEqual([
      ["2026-12-03", 5461.61, 1],
      ["2026-12-02", 5509.51, 2],
      ["2026-12-01", 5828.8, 4],
    ]);
    // Neto del día en centavos: −320 + 0,71.
    expect(days[1].net).toBe(-319.29);
  });

  it("la serie del mes arranca en el saldo inicial y sigue el cierre de cada día", () => {
    expect(monthBalanceSeries(december, "2026-12", 4979.1)).toEqual([
      { date: "2026-12-01", balance: 4979.1 },
      { date: "2026-12-01", balance: 5828.8 },
      { date: "2026-12-02", balance: 5509.51 },
      { date: "2026-12-03", balance: 5461.61 },
    ]);
  });

  it("entradas y salidas del mes suman en centavos", () => {
    expect(monthFlows(december)).toEqual({ income: 950.71, expense: 468.2 });
  });
});

describe("detalle de gastos e ingresos (filtros de Movimientos)", () => {
  it("los gastos propios: total, cuántos y por categoría; el préstamo entregado va aparte", () => {
    const expense = flowBreakdown(december, "expense");
    expect(expense).toMatchObject({ kind: "expense", total: 368.2, count: 4, others: 100 });
    expect(expense.categories.map((c) => [c.key, c.amount, c.count])).toEqual([["home", 320], ["food", 48.2]].map(([k, a]) => [k, a, k === "home" ? 1 : 3]));
    // Lo de «Salió» del mes = gastos propios + lo que va aparte.
    expect(expense.total + expense.others).toBeCloseTo(monthFlows(december).expense);
  });

  it("los ingresos propios sin el interés del banco, que va aparte", () => {
    const income = flowBreakdown(december, "income");
    expect(income).toMatchObject({ total: 950, count: 1, others: 0.71 });
    expect(income.categories).toEqual([{ key: "none", name: "Sin categoría", color: "#94a3b8", amount: 950, share: 1, count: 1 }]);
  });

  it("qué movimientos pasan cada filtro", () => {
    expect(december.map((t) => [t.id, ownFlow(t)])).toEqual([
      ["mercado", "expense"], ["interes", null], ["arriendo", "expense"], ["prestamo", null], ["sueldo", "income"], ["pan", "expense"], ["leche", "expense"],
    ]);
  });

  it("sin movimientos: todo en cero", () => {
    expect(flowBreakdown([], "expense")).toEqual({ kind: "expense", total: 0, count: 0, categories: [], others: 0 });
  });
});

describe("en qué se fue el dinero", () => {
  it("solo gastos propios (sin préstamos), por categoría y de mayor a menor, sin restos de punto flotante", () => {
    const { total, slices } = expensesByCategory(december);
    expect(total).toBe(368.2);
    expect(slices.map((s) => [s.name, s.amount])).toEqual([["Hogar", 320], ["Alimentación", 48.2]]);
    expect(slices[0].share + slices[1].share).toBeCloseTo(1);
  });
});

describe("Resumen sin que el interés tape los movimientos", () => {
  it("junta el interés en una sola línea", () => {
    const recent = recentWithoutInterest(december, 3);
    expect(recent.rows.map((t) => t.id)).toEqual(["mercado", "arriendo", "prestamo"]);
    expect(recent.interest).toEqual({ total: 0.71, count: 1 });
  });

  it("agrupa el historial de interés por mes, el más reciente primero", () => {
    const groups = accrualMonths([
      { accrualOn: "2026-11-30", recordedAmount: 0.63, computedAmount: 0.63 },
      { accrualOn: "2026-12-02", recordedAmount: 0.71, computedAmount: 0.71 },
      { accrualOn: "2026-11-27", recordedAmount: 0, computedAmount: 1.89 },
      { accrualOn: "2026-12-01", recordedAmount: 0.75, computedAmount: 0.75 },
    ]);
    expect(groups.map((g) => [g.month, g.items.length, g.total])).toEqual([["2026-12", 2, 1.46], ["2026-11", 2, 2.52]]);
  });
});

describe("efectivo (docs/efectivo.md)", () => {
  const withCash = [
    tx("pan", "expense", "2.50", "2026-12-10", "37.50", { account: "cash", category_id: "food", category_name: "Alimentación" }),
    tx("retiro-banco", "expense", "40.00", "2026-12-09", "960.00", { transfer_id: "t1" }),
    tx("retiro-efectivo", "income", "40.00", "2026-12-09", "40.00", { account: "cash", transfer_id: "t1" }),
    tx("luz", "expense", "30.00", "2026-12-08", "1000.00", { category_id: "home", category_name: "Hogar" }),
  ];

  it("retirar o depositar no es gasto ni ingreso, ni siquiera «otros»", () => {
    const expenses = flowBreakdown(withCash, "expense");
    expect(expenses).toMatchObject({ total: 32.5, count: 2, others: 0 });
    expect(flowBreakdown(withCash, "income")).toMatchObject({ total: 0, count: 0, others: 0 });
    expect(withCash.map(ownFlow)).toEqual(["expense", null, null, "expense"]);
  });

  it("el gasto en efectivo cuenta en su categoría como cualquier gasto", () => {
    expect(expensesByCategory(withCash).slices.map((s) => [s.name, s.amount])).toEqual([["Hogar", 30], ["Alimentación", 2.5]]);
  });
});
