// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import Page from "./page";

vi.mock("@/components/admin/Sidebar", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ children, href }: React.PropsWithChildren<{ href: string }>) => <a href={href}>{children}</a>,
}));

const month = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit" }).format(new Date());

const interestOn = {
  settings: { enabled: true, effectiveRate: 0.0475, annualRate: 0.046496, dayBasis: 360, includeGroupCapital: true, startOn: "2026-10-19", accountLabel: "Cuenta de interés flexible" },
  rateLabel: "4,75 % efectiva → 4,6496 % nominal / 360",
  summary: {
    monthTotal: 1.24, yearTotal: 1.24, lifetimeTotal: 1.24, accrualCount: 2,
    last: null,
    next: { accrualOn: "2026-10-21", days: 1, estimatedAmount: 0.62, baseBalance: 4763.55, postsAt: "2026-10-22 00:30" },
  },
  accruals: [
    { id: "a2", accrualOn: "2026-10-20", days: 1, personalBalance: 2671.13, groupCapital: 2090.56, baseBalance: 4761.69, annualRate: 0.0466, dayBasis: 360, computedAmount: 0.62, bankAmount: null, recordedAmount: 0.62, estimated: false },
    { id: "a1", accrualOn: "2026-10-19", days: 1, personalBalance: 2671.13, groupCapital: 2089.94, baseBalance: 4761.07, annualRate: 0.0466, dayBasis: 360, computedAmount: 0.62, bankAmount: 0.63, recordedAmount: 0.63, estimated: true },
  ],
  upcomingHolidays: [{ date: "2026-11-02", name: "Día de Difuntos" }],
};
const interestOff = { ...interestOn, settings: { ...interestOn.settings, enabled: false, startOn: null }, summary: { ...interestOn.summary, next: null, accrualCount: 0, monthTotal: 0, yearTotal: 0, lifetimeTotal: 0 }, accruals: [] };

const projection = {
  baseBalance: 4761.07, personalBalance: 2681.13, groupCapital: 2079.94, effectiveRate: 0.0475, annualRate: 0.046496, dayBasis: 360,
  monthlyDeposit: 0, fromDate: "2026-10-19",
  months: [
    { month: "2026-10", interest: 9.87, endBalance: 4770.94, businessDays: 10, partial: true },
    { month: "2026-11", interest: 16.7, endBalance: 4787.64, businessDays: 19, partial: false },
    { month: "2026-12", interest: 21.08, endBalance: 4808.72, businessDays: 22, partial: false },
  ],
  totalInterest: 47.65, endBalance: 4808.72, holidaysKnownUntil: "2027-01-01", approximate: true,
};

const baseData = {
  profile: { first_name: "Nixon", middle_name: "José", last_name: "Andrade", second_last_name: "Velez", opening_balance: "100" },
  month,
  interest: interestOn as unknown,
  summary: { personal_balance: 100, linked_capital: 200, balance: 300, income: "30", loan_recovered: "10", expense: "5", loaned: "24", pending_expenses: "5" },
  transactions: [
    { id: "t", kind: "expense", amount: "5", occurred_on: "2026-09-01", description: "Luz pagada", obligation_id: "o" },
    { id: "ti", kind: "income", amount: "0.62", occurred_on: "2026-10-20", description: "Interés cuenta de interés flexible", notes: "Saldo base $4.761,07 · 1 día", interest_accrual_id: "a2", interest_days: 1 },
  ],
  categories: [],
  linked_groups: [{ id: "g1", name: "Grupo 2026", capital_available: 200 }],
  descriptions: [],
  obligations: [{ id: "o", kind: "expense", frequency: "monthly", amount: "5", description: "Luz", due_on: "2020-01-01", reminder_due: true }],
  loans: [{ id: "l", borrower_name: "María López", description: "Préstamo", original_amount: "24", outstanding_amount: "14", lent_on: "2026-01-01", reminder_due: false, payments: [{ id: "p", amount: "10", paid_on: "2026-02-01" }] }],
};

let current: typeof baseData;
const posts = () => vi.mocked(fetch).mock.calls.filter(([, options]) => options?.method && options.method !== "GET");

beforeEach(() => {
  current = baseData;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (String(url).endsWith("/groups") ? [] : String(url).includes("/interest/projection") ? projection : String(url).includes("?month=") ? current : {}),
    })),
  );
});

const open = async () => {
  render(<Page params={Promise.resolve({ userId: "u" })} />);
  await screen.findByText("Andrade Velez - Nixon José");
};
const goTo = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("gestión personal: resumen", () => {
  it("muestra el nombre completo y el total bajo gestión con su desglose", async () => {
    await open();
    expect(screen.getByText("Total bajo gestión")).toBeInTheDocument();
    expect(screen.getByText(/Dinero personal/)).toBeInTheDocument();
    expect(screen.getByText(/Capital de grupos/)).toBeInTheDocument();
    expect(screen.getAllByText(/300,00/).length).toBeGreaterThan(0);
  });

  it("sigue funcionando si el interés no se pudo cargar (interest: null)", async () => {
    current = { ...baseData, interest: null };
    await open();
    expect(screen.getByText("Total bajo gestión")).toBeInTheDocument();
    goTo("Interés");
    expect(screen.getByText("El interés no está disponible")).toBeInTheDocument();
  });

  it("ya no ofrece planificación recurrente ni presupuestos (funciones sin uso retiradas)", async () => {
    await open();
    expect(screen.queryByText(/Recurrentes/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Presupuesto por categoría/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Panorama proyectado/)).not.toBeInTheDocument();
  });
});

describe("gestión personal: pagos", () => {
  it("pide confirmación antes de descontar un pago y no envía nada hasta confirmar", async () => {
    await open();
    goTo("Por pagar");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pago" }));
    expect(screen.getByText(/se descontarán/)).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Sí, ya pagué" }));
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "/api/admin/personal/u/obligations/o/confirm",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ dueOn: "2020-01-01" }) }),
    ));
  });

  it("pide confirmación antes de eliminar un pendiente y envía solo el vencimiento elegido", async () => {
    await open();
    goTo("Por pagar");
    fireEvent.click(screen.getByRole("button", { name: "Eliminar pendiente Luz" }));
    expect(screen.getByText("Eliminar pago pendiente")).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(posts()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Eliminar pendiente Luz" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar pendiente" }));
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "/api/admin/personal/u/obligations/o/deactivate",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ dueOn: "2020-01-01" }) }),
    ));
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/confirm"))).toBe(false);
  });

  it("separa los pagos pendientes de los confirmados", async () => {
    await open();
    goTo("Por pagar");
    fireEvent.click(screen.getByRole("button", { name: "Confirmados" }));
    await waitFor(() => expect(screen.getByText("Luz pagada")).toBeInTheDocument());
  });
});

describe("gestión personal: por cobrar", () => {
  it("muestra el avance de la recuperación y el estado del recordatorio", async () => {
    await open();
    goTo("Por cobrar");
    expect(screen.getByText("María López")).toBeInTheDocument();
    expect(screen.getByText("Sin recordatorio pendiente")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42");
  });
});

describe("gestión personal: interés diario", () => {
  it("si está desactivado ofrece activarlo y envía el ajuste elegido", async () => {
    current = { ...baseData, interest: interestOff };
    await open();
    goTo("Interés");
    expect(screen.getByText(/Desactivado\. Actívalo/)).toBeInTheDocument();
    // Antes de guardar muestra qué nominal se aplicará con la efectiva escrita.
    expect(screen.getByText("4,6496 %")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Activar interés diario" }));
    await waitFor(() => {
      const put = posts().find(([url, options]) => String(url).endsWith("/interest") && options?.method === "PUT");
      expect(put).toBeTruthy();
      const body = JSON.parse(String(put![1]!.body));
      // Se envía la EFECTIVA del tarifario; el backend deriva la nominal.
      expect(body).toMatchObject({ enabled: true, effectiveRate: 0.0475, dayBasis: 360, includeGroupCapital: true });
      expect(body.annualRate).toBeUndefined();
      expect(body.startOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  it("muestra el próximo interés, su cálculo y el historial con la base de cada día", async () => {
    await open();
    goTo("Interés");
    expect(screen.getByText("Cómo se calculará el próximo")).toBeInTheDocument();
    expect(screen.getByText("Historial de interés")).toBeInTheDocument();
    expect(screen.getAllByText(/base \$4\.761,07/).length).toBeGreaterThan(0);
    expect(screen.getByText("Estimado")).toBeInTheDocument();
    expect(screen.getByText("Día de Difuntos")).toBeInTheDocument();
  });

  it("concilia un día con el monto que acreditó el banco", async () => {
    await open();
    goTo("Interés");
    fireEvent.click(screen.getAllByRole("button", { name: /Conciliar el interés del/ })[0]);
    const input = await screen.findByPlaceholderText("0,00");
    fireEvent.change(input, { target: { value: "0,63" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      expect.stringMatching(/\/interest\/accruals\/a[12]\/reconcile$/),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ bankAmount: 0.63 }) }),
    ));
  });

  it("desactivar el interés conserva el historial y solo envía enabled:false", async () => {
    await open();
    goTo("Interés");
    fireEvent.click(screen.getByRole("switch", { name: "Interés diario" }));
    await waitFor(() => {
      const put = posts().find(([, options]) => options?.method === "PUT");
      expect(JSON.parse(String(put![1]!.body))).toEqual({ enabled: false });
    });
  });
});

describe("gestión personal: modelo predictivo y horario del interés", () => {
  it("explica que el interés se entrega a las 00:30 del día siguiente", async () => {
    await open();
    goTo("Interés");
    expect(screen.getByText(/00:30 del día siguiente/)).toBeInTheDocument();
    expect(screen.queryByText(/23:55/)).not.toBeInTheDocument();
  });

  it("proyecta el interés mensual con el saldo actual y avisa de los supuestos", async () => {
    await open();
    goTo("Interés");
    expect(await screen.findByText("Proyección de interés")).toBeInTheDocument();
    expect(await screen.findByText("Un mes típico")).toBeInTheDocument();
    expect(screen.getByText("Total en 12 meses")).toBeInTheDocument();
    expect(screen.getByText("Saldo estimado al final")).toBeInTheDocument();
    expect(screen.getByText(/Supuestos de la estimación/)).toBeInTheDocument();
    expect(screen.getByText("Aproximado")).toBeInTheDocument();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining("/interest/projection?months=12"), expect.anything());
  });

  it("recalcula con un aporte mensual y con otro horizonte", async () => {
    await open();
    goTo("Interés");
    await screen.findByText("Un mes típico");
    fireEvent.change(screen.getByLabelText("Aporte mensual"), { target: { value: "200" } });
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining("months=12&monthlyDeposit=200"), expect.anything()));
    fireEvent.click(screen.getByRole("button", { name: "24 meses" }));
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining("months=24&monthlyDeposit=200"), expect.anything()));
  });

  it("también proyecta con el interés desactivado, para ver qué rendiría", async () => {
    current = { ...baseData, interest: interestOff };
    await open();
    goTo("Interés");
    expect(await screen.findByText("Proyección de interés")).toBeInTheDocument();
  });
});

describe("gestión personal: movimientos", () => {
  it("identifica el interés como un tipo propio y permite filtrarlo", async () => {
    await open();
    goTo("Movimientos");
    expect(screen.getByText("Luz pagada")).toBeInTheDocument();
    const interest = screen.getByText("Interés cuenta de interés flexible");
    expect(interest).toBeInTheDocument();
    expect(within(interest.closest("li")!).getByText(/Interés · 1 día/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Interés", pressed: false }));
    expect(screen.queryByText("Luz pagada")).not.toBeInTheDocument();
    expect(screen.getByText("Interés cuenta de interés flexible")).toBeInTheDocument();
  });
});
