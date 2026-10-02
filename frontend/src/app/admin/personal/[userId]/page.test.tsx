// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import Page from "./page";
vi.mock("@/components/admin/Sidebar", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ children, href }: React.PropsWithChildren<{ href: string }>) => <a href={href}>{children}</a>,
}));
const data = {
  profile: {
    first_name: "Nixon",
    middle_name: "José",
    last_name: "Andrade",
    second_last_name: "Velez",
    opening_balance: "100",
  },
  month: new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Guayaquil",
    year: "numeric",
    month: "2-digit",
  }).format(new Date()),
  summary: {
    personal_balance: 100,
    linked_capital: 200,
    balance: 300,
    income: "30",
    loan_recovered: "10",
    expense: "5",
    loaned: "24",
  },
  transactions: [
    {
      id: "t",
      kind: "expense",
      amount: "5",
      occurred_on: "2026-09-01",
      description: "Luz pagada",
      obligation_id: "o",
    },
  ],
  categories: [],
  linked_groups: [],
  recurrences: [],
  recurrence_history: [],
  budgets: [],
  descriptions: [],
  obligations: [
    {
      id: "o",
      kind: "expense",
      frequency: "monthly",
      amount: "5",
      description: "Luz",
      due_on: "2020-01-01",
      reminder_due: true,
    },
  ],
  loans: [
    {
      id: "l",
      borrower_name: "María López",
      description: "Préstamo",
      original_amount: "24",
      outstanding_amount: "14",
      lent_on: "2026-01-01",
      reminder_due: false,
      payments: [{ id: "p", amount: "10", paid_on: "2026-02-01" }],
    },
  ],
};
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (url.endsWith("/groups") ? [] : data),
    })),
  );
});
describe("gestión personal", () => {
  it("mantiene los pagos separados del registro de movimientos y muestra nombres completos", async () => {
    render(<Page params={Promise.resolve({ userId: "u" })} />);
    expect(
      await screen.findByText("Andrade Velez - Nixon José"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pago" }));
    expect(screen.getByText(/se descontarán/)).toBeInTheDocument();
    expect(
      vi
        .mocked(fetch)
        .mock.calls.every(
          ([, options]) => !options?.method || options.method === "GET",
        ),
    ).toBe(true);
  });
  it("pide confirmación antes de eliminar un pendiente y envía solo el vencimiento elegido", async () => {
    render(<Page params={Promise.resolve({ userId: "u" })} />);
    await screen.findByText("Andrade Velez - Nixon José");

    fireEvent.click(screen.getByRole("button", { name: "Eliminar pendiente Luz" }));
    expect(screen.getByText("Eliminar pago pendiente")).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(vi.mocked(fetch).mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Eliminar pendiente Luz" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar pendiente", exact: true }));
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "/api/admin/personal/u/obligations/o/deactivate",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ dueOn: "2020-01-01" }) }),
    ));
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/confirm"))).toBe(false);
  });
  it("permite revisar abonos y filtrar pagos confirmados", async () => {
    render(<Page params={Promise.resolve({ userId: "u" })} />);
    await screen.findByText("Andrade Velez - Nixon José");
    fireEvent.click(screen.getByRole("button", { name: "Por cobrar" }));
    expect(screen.getByText("María López")).toBeInTheDocument();
    expect(screen.getByText("Sin recordatorio pendiente")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "42",
    );
    fireEvent.click(screen.getByRole("button", { name: "Recurrentes" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmados" }));
    await waitFor(() =>
      expect(screen.getByText("Luz pagada")).toBeInTheDocument(),
    );
  });
  it("permite planificar recurrencias sin registrarlas como movimientos", async () => {
    render(<Page params={Promise.resolve({ userId: "u" })} />);
    await screen.findByText("Andrade Velez - Nixon José");

    fireEvent.click(screen.getByRole("button", { name: "Recurrentes" }));
    expect(
      screen.getByText(/No hay recurrencias planificadas/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Nueva proyección" }),
    );
    fireEvent.change(screen.getByLabelText("Descripción"), {
      target: { value: "Internet" },
    });
    fireEvent.change(screen.getByLabelText("Monto"), {
      target: { value: "35" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Guardar planificación" }),
    );

    await waitFor(() =>
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        "/api/admin/personal/u/recurrences",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const [, options] = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => url === "/api/admin/personal/u/recurrences")!;
    expect(JSON.parse(String(options?.body))).toMatchObject({
      kind: "expense",
      frequency: "monthly",
      description: "Internet",
      amount: 35,
    });
    expect(
      screen.getByText('Valores repetitivos previstos'),
    ).toBeInTheDocument();
  });
  it("prellena un movimiento real desde una proyección sin registrarlo automáticamente", async () => {
    const dataWithRecurrence = {
      ...data,
      recurrences: [
        {
          id: "recurrence-1",
          kind: "income",
          frequency: "monthly",
          amount: "1000",
          description: "Sueldo",
          start_on: "2026-09-01",
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () => (url.endsWith("/groups") ? [] : dataWithRecurrence),
      })),
    );
    render(<Page params={Promise.resolve({ userId: "u" })} />);
    await screen.findByText("Andrade Velez - Nixon José");
    fireEvent.click(screen.getByRole("button", { name: "Recurrentes" }));
    fireEvent.click(screen.getByRole("button", { name: "Registrar ahora" }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Descripción")).toHaveValue("Sueldo");
    expect(screen.getByLabelText("Monto")).toHaveValue(1000);
    expect(
      vi
        .mocked(fetch)
        .mock.calls.every(
          ([, options]) => !options?.method || options.method === "GET",
        ),
    ).toBe(true);
  });
  it("permite definir un presupuesto mensual sin registrar un movimiento", async () => {
    const dataWithBudget = {
      ...data,
      categories: [
        { id: "services", kind: "expense", name: "Servicios", color: "#0ea5e9" },
      ],
      budgets: [
        { id: "budget", category_id: "services", period: data.month, amount: "60", category_name: "Servicios" },
      ],
      transactions: [
        { ...data.transactions[0], category_id: "services", category_name: "Servicios" },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () => (url.endsWith("/groups") ? [] : dataWithBudget),
      })),
    );
    render(<Page params={Promise.resolve({ userId: "u" })} />);
    await screen.findByText("Andrade Velez - Nixon José");
    expect(screen.getByText("Presupuesto por categoría")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Presupuesto de Servicios")).toHaveValue(60));
    fireEvent.change(screen.getByLabelText("Presupuesto de Servicios"), {
      target: { value: "75" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() =>
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        "/api/admin/personal/u/budgets",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const [, options] = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => url === "/api/admin/personal/u/budgets")!;
    expect(JSON.parse(String(options?.body))).toEqual({
      categoryId: "services",
      period: data.month,
      amount: 75,
    });
  });
  it("muestra el historial de creación y desactivación de las reglas", async () => {
    const dataWithHistory = {
      ...data,
      recurrence_history: [
        {
          id: "history-1",
          recurrence_id: "recurrence-1",
          event_type: "deactivated",
          actor_name: "Ana Administradora",
          occurred_at: "2026-09-19T15:00:00-05:00",
          description: "Internet",
          kind: "expense",
          frequency: "monthly",
          amount: "35",
          start_on: "2026-09-01",
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () => (url.endsWith("/groups") ? [] : dataWithHistory),
      })),
    );
    render(<Page params={Promise.resolve({ userId: "u" })} />);
    await screen.findByText("Andrade Velez - Nixon José");
    fireEvent.click(screen.getByRole("button", { name: "Recurrentes" }));

    expect(screen.getByText("Historial de planificación")).toBeInTheDocument();
    expect(
      screen.getByText(/Regla desactivada · Internet/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Ana Administradora/)).toBeInTheDocument();
  });
  it("ofrece reintentar si falla la consulta", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, json: async () => ({}) })),
    );
    render(<Page params={Promise.resolve({ userId: "u" })} />);
    expect(
      await screen.findByRole("button", { name: "Reintentar" }),
    ).toBeInTheDocument();
  });
});
