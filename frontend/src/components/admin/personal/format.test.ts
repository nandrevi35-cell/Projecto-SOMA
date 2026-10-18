import { describe, expect, it } from "vitest";
import { formatRatePct, nominalFromEffective } from "./format";

describe("tasa efectiva -> nominal", () => {
  it("4,75 % efectiva = 4,6496 % nominal, igual que el backend (fórmula mensual del BCE)", () => {
    expect(nominalFromEffective(0.0475)).toBe(0.046496);
  });
  it("muestra los cuatro decimales de la nominal", () => {
    expect(formatRatePct(0.046496)).toMatch(/4[,.]6496/);
    expect(formatRatePct(0.0475)).toMatch(/4[,.]75/);
  });
});
