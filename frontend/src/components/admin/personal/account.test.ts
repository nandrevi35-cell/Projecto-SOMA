import { describe, expect, it } from "vitest";
import { accountBalanceSeries, accountDays, accountFlows, accountItems, accountNetByDay, accountSomaFines, recentAccountItems } from "./account";
import type { AccountRow, Transaction } from "./types";

const group = (id: string, day: string, amount: number, balanceAfter: number, extra: Partial<Extract<AccountRow, { source: "group" }>> = {}): AccountRow =>
  ({ id, source: "group", groupId: "g", groupName: "Grupo 2026", kind: "payment", day, title: id, detail: null, amount, balanceAfter, transfer: false, parentId: null, ...extra });

// Como llegan del backend: del más reciente al más antiguo, la multa justo debajo de su pago.
const rows: AccountRow[] = [
  { id: "p:mercado", source: "personal", transactionId: "mercado", day: "2026-12-05", amount: -40, balanceAfter: 1085 },
  group("g:v:2", "2026-12-04", 25, 1125),
  group("g:sf:v:2", "2026-12-04", -3, 1125, { kind: "soma_fines", transfer: true, parentId: "g:v:2", detail: "Multa de Pérez - Ana" }),
  group("g:l:1", "2026-12-02", -100, 1100, { kind: "loan" }),
  group("g:sf:a:1", "2026-12-02", -2, 1200, { kind: "soma_fines", transfer: true }),
];
const transactions = [{ id: "mercado", kind: "expense", amount: "40.00", occurred_on: "2026-12-05", description: "Mercado", balance_after: "300.00" } as Transaction];

describe("estado de cuenta de toda la cuenta", () => {
  it("pega la multa a su pago y usa el saldo de la cuenta en lo personal", () => {
    const items = accountItems(rows, transactions);
    expect(items.map((i) => [i.id, i.type === "group" ? i.attached.map((a) => a.id) : Number(i.transaction.balance_after)])).toEqual([
      ["p:mercado", 1085],
      ["g:v:2", ["g:sf:v:2"]],
      ["g:l:1", []],
      ["g:sf:a:1", []],
    ]);
    expect(accountDays(items).map((d) => [d.day, d.closing, d.items.length])).toEqual([
      ["2026-12-05", 1085, 1],
      ["2026-12-04", 1125, 1],
      ["2026-12-02", 1100, 2],
    ]);
    expect(accountBalanceSeries(items, "2026-12", 1200)).toEqual([
      { date: "2026-12-01", balance: 1200 },
      { date: "2026-12-02", balance: 1100 },
      { date: "2026-12-04", balance: 1125 },
      { date: "2026-12-05", balance: 1085 },
    ]);
  });

  it("los traspasos al Fondo SOMA no cuentan como entradas ni salidas", () => {
    expect(accountFlows(rows)).toEqual({ income: 25, expense: 140, groupsIncome: 25, groupsExpense: 100 });
    expect(accountSomaFines(rows)).toBe(5);
    expect(accountNetByDay(rows).get("2026-12-04")).toBe(25);
  });
});

describe("últimos movimientos de la cuenta (Resumen)", () => {
  it("junta el interés en una línea y deja ver los pagos de los grupos", () => {
    const withInterest: AccountRow[] = [
      { id: "p:int", source: "personal", transactionId: "int", day: "2026-12-06", amount: 0.62, balanceAfter: 1085.62 },
      ...rows,
    ];
    const txs = [...transactions, { id: "int", kind: "income", amount: "0.62", occurred_on: "2026-12-06", description: "Interés", interest_accrual_id: "a1" } as Transaction];
    const recent = recentAccountItems(accountItems(withInterest, txs), 2);
    expect(recent.items.map((i) => i.id)).toEqual(["p:mercado", "g:v:2"]);
    expect(recent.interest).toEqual({ total: 0.62, count: 1 });
  });
});
