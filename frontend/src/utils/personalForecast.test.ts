import { describe, expect, it } from "vitest";
import { personalForecast, recurrenceOccurrencesInMonth } from "./personalForecast";

describe("proyección personal recurrente", () => {
  it("cuenta todas las ocurrencias semanales del mes respetando la fecha de inicio", () => {
    const occurrences = recurrenceOccurrencesInMonth(
      {
        id: "weekly",
        kind: "expense",
        frequency: "weekly",
        amount: "10",
        description: "Transporte",
        start_on: "2026-09-09",
        day_of_week: 3,
      },
      "2026-09",
    );
    expect(occurrences.map((item) => item.date)).toEqual([
      "2026-09-09",
      "2026-09-16",
      "2026-09-23",
      "2026-09-30",
    ]);
  });

  it("ajusta el día 31 al último día del mes y calcula el neto", () => {
    const forecast = personalForecast(
      [
        {
          id: "income",
          kind: "income",
          frequency: "monthly",
          amount: "1000",
          description: "Sueldo",
          start_on: "2026-01-31",
          day_of_month: 31,
        },
        {
          id: "expense",
          kind: "expense",
          frequency: "monthly",
          amount: "80",
          description: "Internet",
          start_on: "2026-01-15",
          day_of_month: 31,
        },
      ],
      "2026-02",
    );
    expect(forecast.occurrences.map((item) => item.date)).toEqual([
      "2026-02-28",
      "2026-02-28",
    ]);
    expect(forecast).toMatchObject({ income: 1000, expense: 80, net: 920 });
  });

  it("no proyecta una regla anual fuera del mes en que corresponde", () => {
    expect(
      recurrenceOccurrencesInMonth(
        {
          id: "annual",
          kind: "expense",
          frequency: "yearly",
          amount: "50",
          description: "Dominio",
          start_on: "2026-06-10",
        },
        "2026-09",
      ),
    ).toEqual([]);
  });
});
