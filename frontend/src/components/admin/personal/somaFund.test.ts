import { describe, expect, it } from "vitest";
import { somaFineConcept, somaFundMonths, somaFundSeries, somaFundTotals } from "./somaFund";
import type { SomaFundMovement } from "./types";

const m = (id: string, day: string, amount: number, balanceAfter: number, over: Partial<SomaFundMovement> = {}): SomaFundMovement => ({
  id, day, at: `${day}T10:00:00.000`, amount, balanceAfter, memberName: "Pérez - Ana", chargeType: "fee", via: "payment",
  groupId: "g1", groupName: "Grupo 2026", ...over,
});

const list = [
  m("a", "2026-02-19", 9.75, 9.75),
  m("b", "2026-05-22", 12, 21.75, { chargeType: "loan_interest", via: "savings" }),
  m("c", "2026-05-22", 0.1, 21.85, { chargeType: "fine", groupName: "Grupo 2027" }),
];

describe("Fondos de SOMA", () => {
  it("nombra cada multa por lo que la causó", () => {
    expect(somaFineConcept({ chargeType: "fee" })).toBe("Multa de cuota");
    expect(somaFineConcept({ chargeType: "loan_interest" })).toBe("Multa de préstamo");
    expect(somaFineConcept({ chargeType: "fine" })).toBe("Multa fijada al suspender");
  });

  it("la gráfica arranca en 0 y junta las multas del mismo día", () => {
    expect(somaFundSeries(list)).toEqual([
      { date: "2026-02-18", balance: 0 },
      { date: "2026-02-19", balance: 9.75 },
      { date: "2026-05-22", balance: 21.85 },
    ]);
    expect(somaFundSeries([])).toEqual([]);
  });

  it("suma en centavos por grupo, por concepto y lo pagado con ahorro", () => {
    const t = somaFundTotals(list);
    expect(t.total).toBe(21.85);
    expect(t.count).toBe(3);
    expect(t.byGroup).toEqual([{ label: "Grupo 2026", amount: 21.75 }, { label: "Grupo 2027", amount: 0.1 }]);
    expect(t.withSavings).toBe(12);
  });

  it("lista los meses del más reciente al más antiguo", () => {
    const months = somaFundMonths(list);
    expect(months.map((x) => [x.month, x.total, x.rows.map((r) => r.id)])).toEqual([
      ["2026-05", 12.1, ["c", "b"]],
      ["2026-02", 9.75, ["a"]],
    ]);
  });
});
