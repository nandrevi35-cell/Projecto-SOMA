import { describe, expect, it } from "vitest";
import { daysBetween, longDay, money, moneyParts } from "./format";

describe("formato del panel del socio", () => {
  it("escribe el dinero como la web: separador de miles y dos decimales", () => {
    expect(money(12758.37)).toBe("$12,758.37");
    expect(money(20)).toBe("$20.00");
    expect(money(0.5)).toBe("$0.50");
    expect(money(-980.1)).toBe("-$980.10");
    expect(moneyParts(1234567.891)).toEqual({ whole: "$1,234,567", cents: ".89" });
  });
  it("fechas en palabras y días entre fechas", () => {
    expect(longDay("2027-01-12", "2026-12-15")).toBe("12 de enero de 2027");
    expect(longDay("2026-12-20", "2026-12-15")).toBe("20 de diciembre");
    expect(daysBetween("2026-12-15", "2027-01-12")).toBe(28);
  });
});
