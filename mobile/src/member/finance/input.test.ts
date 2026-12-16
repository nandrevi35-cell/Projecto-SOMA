import { describe, expect, it } from "vitest";
import { dayParts, monthGrid, parseAmount, requestId, shiftMonth, shiftPeriod, todayEcuador } from "./input";

describe("formularios de Mis finanzas", () => {
  it("lee montos con coma o punto y rechaza lo que no es dinero", () => {
    expect(parseAmount("12,50")).toBe(12.5);
    expect(parseAmount(" 1500 ")).toBe(1500);
    expect(parseAmount("0.99")).toBe(0.99);
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("1.234")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });
  it("usa el día de Ecuador aunque en UTC ya sea mañana", () => {
    expect(todayEcuador(new Date("2026-12-17T03:30:00Z"))).toBe("2026-12-16");
  });
  it("arma el calendario con el lunes primero", () => {
    const weeks = monthGrid(2026, 12); // 1 de diciembre de 2026 es martes
    expect(weeks[0]).toEqual([null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(monthGrid(2027, 2).flat().filter(Boolean)).toHaveLength(28);
  });
  it("se mueve entre meses y años", () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2027, 1, -1)).toEqual({ year: 2026, month: 12 });
    expect(shiftPeriod("2026-12", 1)).toBe("2027-01");
    expect(shiftPeriod("2026-01", -1)).toBe("2025-12");
  });
  it("saca el día de la semana y del mes", () => {
    expect(dayParts("2026-12-16")).toEqual({ dayOfMonth: 16, dayOfWeek: 3 });
  });
  it("genera claves UUID v4 válidas", () => {
    expect(requestId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(requestId()).not.toBe(requestId());
  });
});
