// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import Page from "./page";
import MemberPage from "@/app/(user)/dashboard/personal/page";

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

const matricula = { id: "p1", kind: "expense", amount: "300", planned_on: "2099-11-30", description: "Matrícula", status: "planned" };
const sueldo = { id: "p2", kind: "income", amount: "500", planned_on: "2099-12-15", description: "Sueldo", status: "planned" };
const planning = {
  today: "2099-10-29", until: "2099-12-15", maxUntil: "2104-12-31",
  personalBalance: 100, plannedExpense: 300, plannedIncome: 500, available: -200, projectedWithoutInterest: 300,
  interest: { enabled: true, included: true, effectiveRate: 0.0475, groupCapital: 0, fromDate: "2099-10-30", total: 0.9, approximate: false },
  endBalance: 300.9,
  lowest: { date: "2099-11-30", balance: -199.6 },
  firstShortfall: { date: "2099-11-30", balance: -199.6 },
  events: [
    { id: "payment:o:2020-01-01", source: "payment", refId: "o", description: "Luz", actionable: true, frequency: "monthly", plannedOn: "2020-01-01", appliedOn: "2099-10-29", overdue: true, kind: "expense", amount: 5, interestBefore: 0, balanceAfter: 95 },
    { id: "payment:o:2099-11-01", source: "payment", refId: "o", description: "Luz", actionable: false, frequency: "monthly", plannedOn: "2099-11-01", appliedOn: "2099-11-01", overdue: false, kind: "expense", amount: 5, interestBefore: 0, balanceAfter: 90 },
    { id: "plan:p1", source: "plan", refId: "p1", description: "Matrícula", actionable: true, plannedOn: "2099-11-30", appliedOn: "2099-11-30", overdue: false, kind: "expense", amount: 300, interestBefore: 0.4, balanceAfter: -199.6 },
    { id: "plan:p2", source: "plan", refId: "p2", description: "Sueldo", actionable: true, plannedOn: "2099-12-15", appliedOn: "2099-12-15", overdue: false, kind: "income", amount: 500, interestBefore: 0, balanceAfter: 300.4 },
  ],
  points: [{ date: "2099-10-29", balance: 100 }, { date: "2099-11-30", balance: -199.6 }, { date: "2099-12-15", balance: 300.4 }],
  months: [
    { month: "2099-11", income: 0, expense: 300, interest: 0.4, endBalance: -199.6 },
    { month: "2099-12", income: 500, expense: 0, interest: 0.5, endBalance: 300.9 },
  ],
};

let current: typeof baseData & { plans?: unknown[] | null; goals?: unknown };
const posts = () => vi.mocked(fetch).mock.calls.filter(([, options]) => options?.method && options.method !== "GET");

beforeEach(() => {
  current = baseData;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (String(url).endsWith("/groups") ? [] : String(url).includes("/interest/projection") ? projection : String(url).includes("/plans/projection") ? planning : String(url).includes("?month=") ? current : {}),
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
    expect(screen.getByText(/Dinero propio/)).toBeInTheDocument();
    expect(screen.getByText(/Grupos gestionados/)).toBeInTheDocument();
    expect(screen.getByText(/Fondos de SOMA/)).toBeInTheDocument();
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

describe("gestión personal: Fondos de SOMA", () => {
  it("sin multas en el fondo no muestra la pestaña", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Fondos de SOMA" })).not.toBeInTheDocument();
  });

  it("lista las multas del fondo con el socio completo, el concepto y el saldo", async () => {
    current = {
      ...baseData,
      soma_fund_movements: [
        { id: "v:1", day: "2026-02-19", at: "2026-02-19T10:00:00.000", amount: 9.75, memberName: "Pérez Gómez - Ana María", chargeType: "fee", via: "payment", groupId: "g1", groupName: "Grupo 2026", balanceAfter: 9.75 },
        { id: "t:2", day: "2026-05-22", at: "2026-05-22T10:00:00.000", amount: 12, memberName: "Ruiz Mora - Luis Alberto", chargeType: "loan_interest", via: "savings", groupId: "g1", groupName: "Grupo 2026", balanceAfter: 21.75 },
      ],
    } as typeof current;
    await open();
    goTo("Fondos de SOMA");
    expect(screen.getByText("Pérez Gómez - Ana María")).toBeInTheDocument();
    expect(screen.getByText(/Multa de préstamo · Grupo 2026 .* con su ahorro/)).toBeInTheDocument();
    expect(screen.getAllByText(/21,75/).length).toBeGreaterThan(0);
  });
});

describe("gestión personal: pagos por realizar (dentro de Planificación)", () => {
  it("pide confirmación antes de descontar un pago y no envía nada hasta confirmar", async () => {
    await open();
    goTo("Planificación");
    fireEvent.click(await screen.findByRole("button", { name: /Confirmar pago/ }));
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
    goTo("Planificación");
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar pendiente Luz" }));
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

  it("ya no hay una pestaña aparte de Por pagar; el pago recurrente cuenta cada mes y solo el actual se confirma", async () => {
    current = { ...baseData, plans: [] };
    await open();
    expect(screen.queryByRole("button", { name: "Por pagar" })).not.toBeInTheDocument();
    goTo("Planificación");
    await screen.findByText("Próximo vencimiento");
    expect(screen.getAllByText("Luz")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /Confirmar pago/ })).toHaveLength(1);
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
    expect(screen.getByText("En 12 meses")).toBeInTheDocument();
    expect(screen.getByText("Saldo al final")).toBeInTheDocument();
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
    // En el estado de cuenta el interés va en una fila delgada, con su monto en el color del interés.
    expect(within(interest.closest("li")!).getByText(/^\+\$0,62$/)).toHaveClass("text-teal-700");

    fireEvent.click(screen.getByRole("button", { name: "Interés", pressed: false }));
    expect(screen.queryByText("Luz pagada")).not.toBeInTheDocument();
    expect(screen.getByText("Interés cuenta de interés flexible")).toBeInTheDocument();
  });
});

describe("gestión personal: movimientos de toda la cuenta (con grupos vinculados)", () => {
  it("muestra el pago del grupo con su multa pegada debajo y el saldo de la cuenta", async () => {
    current = {
      ...baseData,
      account_statement: {
        month_start: 1000,
        month_end: 1020,
        rows: [
          { id: "p:t", source: "personal", transactionId: "t", day: "2026-09-02", amount: -5, balanceAfter: 1020 },
          { id: "g1:v:1", source: "group", groupId: "g1", groupName: "Grupo 2026", kind: "payment", day: "2026-09-01", title: "Pago de Pérez Gómez - Ana María", detail: "Cuota", amount: 25, balanceAfter: 1025, transfer: false, parentId: null },
          { id: "g1:sf:v:1", source: "group", groupId: "g1", groupName: "Grupo 2026", kind: "soma_fines", day: "2026-09-01", title: "Multa al Fondo SOMA", detail: "Multa de Pérez Gómez - Ana María", amount: -3, balanceAfter: 1025, transfer: true, parentId: "g1:v:1" },
        ],
      },
    } as typeof current;
    await open();
    // En el Resumen, los últimos movimientos también son los de toda la cuenta.
    expect(within(screen.getByText("Pago de Pérez Gómez - Ana María").closest("li")!).getAllByText(/1\.025,00/).length).toBeGreaterThan(0);
    goTo("Movimientos");
    const payment = screen.getByText("Pago de Pérez Gómez - Ana María").closest("li")!;
    expect(within(payment).getByText(/^\+\$25,00$/)).toBeInTheDocument();
    expect(within(payment).getByText(/\$3,00 de multa → Fondos de SOMA/)).toBeInTheDocument();
    expect(within(payment).getByText("Multa de Pérez Gómez - Ana María")).toBeInTheDocument();
    // El movimiento propio muestra el saldo de TODA la cuenta, no solo el personal.
    expect(within(screen.getByText("Luz pagada").closest("li")!).getByText(/1\.020,00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Grupos", pressed: false }));
    expect(screen.queryByText("Luz pagada")).not.toBeInTheDocument();
    expect(screen.getByText("Pago de Pérez Gómez - Ana María")).toBeInTheDocument();
  });
});

describe("gestión personal: planificación", () => {
  it("aparta los gastos planificados solo en esta vista, avisa cuánto falta y suma el interés proyectado", async () => {
    current = { ...baseData, plans: [matricula, sueldo] };
    await open();
    goTo("Planificación");
    await screen.findByText("Tu dinero planificado");
    expect(screen.getAllByText("Dinero disponible").length).toBeGreaterThan(0);
    expect(screen.getByText(/Te faltan \$?200,00 sin contar ingresos/)).toBeInTheDocument();
    expect(screen.getByText("Interés proyectado")).toBeInTheDocument();
    expect(screen.getByText(/No alcanza/)).toBeInTheDocument();
    expect(screen.getByText("Matrícula")).toBeInTheDocument();
    expect(screen.getByText(/Queda .*199,60/)).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it("al cumplir envía solo monto, fecha y nota, y el movimiento se registra recién ahí", async () => {
    current = { ...baseData, plans: [matricula] };
    await open();
    goTo("Planificación");
    await screen.findByText("Matrícula");
    fireEvent.click(screen.getAllByRole("button", { name: /^Cumplido$/ })[0]);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Se registrará un gasto real/)).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, ya lo pagué" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    const [url, options] = posts()[0];
    expect(url).toBe("/api/admin/personal/u/plans/p1/complete");
    expect(Object.keys(JSON.parse(String(options?.body)))).toEqual(["amount", "occurredOn"]);
    expect(JSON.parse(String(options?.body)).amount).toBe(300);
  });

  it("sigue funcionando si la planificación no se pudo cargar (plans: null)", async () => {
    current = { ...baseData, plans: null };
    await open();
    goTo("Planificación");
    expect(screen.getByText("La planificación aún no está disponible")).toBeInTheDocument();
  });
});

describe("gestión personal: metas de ahorro", () => {
  const goal = {
    id: "g1", name: "Útiles escolares", target_amount: "600.00", target_on: "2027-03-15", movements: [],
    plan: { saved: 150, remaining: 450, progress: 0.25, achieved: false, monthsLeft: 3, perMonth: 150, late: false },
  };

  it("muestra el avance, cuánto apartar al mes y cuánto queda libre", async () => {
    current = { ...baseData, goals: { goals: [goal], totalSaved: 150, free: 2531.13, shortfall: 0 } };
    await open();
    goTo("Metas");
    expect(screen.getByRole("img", { name: /Útiles escolares: 25 %/ })).toBeInTheDocument();
    expect(screen.getByText(/Aparta \$150,00 al mes hasta marzo de 2027/)).toBeInTheDocument();
    expect(screen.getByText("Libre para gastar")).toBeInTheDocument();
  });

  it("apartar envía solo el monto a la meta, sin mover el saldo", async () => {
    current = { ...baseData, goals: { goals: [goal], totalSaved: 150, free: 2531.13, shortfall: 0 } };
    await open();
    goTo("Metas");
    fireEvent.click(screen.getByRole("button", { name: "Apartar" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Apartar" }));
    await waitFor(() => expect(posts().some(([url, options]) => String(url).endsWith("/goals/g1/movements")
      && options?.body === JSON.stringify({ kind: "deposit", amount: 150 }))).toBe(true));
    expect(posts().some(([url]) => String(url).includes("/transactions"))).toBe(false);
  });

  it("sin metas invita a crear la primera", async () => {
    current = { ...baseData, goals: { goals: [], totalSaved: 0, free: 2681.13, shortfall: 0 } };
    await open();
    goTo("Metas");
    expect(screen.getByRole("button", { name: /Crear mi primera meta/ })).toBeInTheDocument();
  });
});

describe("gestión personal del propio usuario", () => {
  const openMine = async () => {
    render(<MemberPage />);
    // El socio ve un saludo con su primer nombre, no su nombre completo como el admin.
    await screen.findByText("Hola, Nixon");
  };

  it("usa solo sus rutas (/api/user/personal), nunca las del admin", async () => {
    await openMine();
    goTo("Interés");
    await screen.findByText("Feriados bancarios");
    const urls = () => vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    await waitFor(() => expect(urls().some((url) => url.startsWith("/api/user/personal/interest/projection"))).toBe(true));
    expect(urls().some((url) => url.startsWith("/api/user/personal?month="))).toBe(true);
    expect(urls().some((url) => url.includes("/api/admin/"))).toBe(false);
  });

  it("maneja sus pagos como el admin, con la misma confirmación", async () => {
    await openMine();
    goTo("Planificación");
    fireEvent.click(await screen.findByRole("button", { name: /Confirmar pago/ }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, ya pagué" }));
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "/api/user/personal/obligations/o/confirm",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ dueOn: "2020-01-01" }) }),
    ));
  });

  it("no puede quitar la gestión ni editar los feriados, y vuelve a Mis grupos", async () => {
    await openMine();
    expect(screen.queryByText("Eliminar gestión personal")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Mis grupos/ })).toHaveAttribute("href", "/dashboard");
    goTo("Interés");
    expect(await screen.findByText(/los carga el administrador/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Eliminar el feriado/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Agregar" })).not.toBeInTheDocument();
  });
});
