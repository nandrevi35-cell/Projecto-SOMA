"use client";

import { FormEvent, ReactNode, useEffect, useState, useRef } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarDays,
  Plus,
  Wallet,
  Link2,
  Unlink,
  Trash2,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import AdminSidebar from "@/components/admin/Sidebar";
import ConfirmationModal from "@/components/ui/ConfirmationModal";
import { toast } from "sonner";
import { personalForecast } from "@/utils/personalForecast";

type Category = {
  id: string;
  kind: "income" | "expense";
  name: string;
  color: string;
};
type Transaction = {
  id: string;
  kind: "income" | "expense";
  amount: string;
  occurred_on: string;
  description: string;
  notes?: string;
  category_id?: string;
  category_name?: string;
  category_color?: string;
  loan_id?: string;
  repayment_loan_id?: string;
  obligation_id?: string;
};
type LinkedGroup = {
  id: string;
  name: string;
  slug?: string;
  capital_available: number;
};
type Recurrence = {
  id: string;
  kind: "income" | "expense";
  frequency: string;
  amount: string;
  description: string;
  start_on: string;
  day_of_month?: number;
  day_of_week?: number;
  category_name?: string;
};
type RecurrenceHistory = {
  id: string;
  recurrence_id: string;
  event_type: "created" | "deactivated";
  actor_name?: string;
  occurred_at: string;
  description: string;
  kind: "income" | "expense";
  frequency: string;
  amount: string;
  start_on: string;
};
type Obligation = {
  id: string;
  kind: "income" | "expense";
  frequency: string;
  amount: string;
  description: string;
  due_on: string;
  reminder_due: boolean;
  category_name?: string;
};
type PersonalLoan = {
  id: string;
  borrower_name: string;
  description?: string;
  original_amount: string;
  outstanding_amount: string;
  lent_on: string;
  reminder_on?: string;
  reminder_due: boolean;
  payments: { id: string; amount: string; paid_on: string; notes?: string }[];
};
type Budget = {
  id: string;
  category_id: string;
  period: string;
  amount: string;
  category_name: string;
  category_color?: string;
};
type Dashboard = {
  profile: {
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    opening_balance: string;
    opening_balance_date: string;
  };
  month: string;
  summary: {
    income: string;
    expense: string;
    loaned: string;
    loan_recovered: string;
    pending_expenses: string;
    balance: number;
    personal_balance: number;
    linked_capital: number;
  };
  transactions: Transaction[];
  categories: Category[];
  linked_groups: LinkedGroup[];
  recurrences: Recurrence[];
  recurrence_history: RecurrenceHistory[];
  obligations: Obligation[];
  loans: PersonalLoan[];
  descriptions: string[];
  budgets: Budget[];
};
const money = new Intl.NumberFormat("es-EC", {
  style: "currency",
  currency: "USD",
});
const formatDate = (value?: string) => {
  if (!value) return "Sin fecha";
  const raw = String(value).slice(0, 10);
  const date = new Date(`${raw}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? "Sin fecha"
    : date.toLocaleDateString("es-EC");
};
const formatDateTime = (value?: string) => {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Sin fecha"
    : date.toLocaleString("es-EC", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/Guayaquil",
      });
};
const ecuadorToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Guayaquil",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export default function PersonalDetailPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const [tab, setTab] = useState<
    "summary" | "recurring" | "loans" | "transactions"
  >("summary");
  const [showLinks, setShowLinks] = useState(false);
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("pending");
  const [movementFilter, setMovementFilter] = useState("all");
  const [loadError, setLoadError] = useState("");
  const requestSequence = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const [paymentConfirm, setPaymentConfirm] = useState<Obligation | null>(null);
  const [userId, setUserId] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [data, setData] = useState<Dashboard | null>(null);
  const [month, setMonth] = useState(ecuadorToday().slice(0, 7));
  const [open, setOpen] = useState<
    "transaction" | "obligation" | "loan" | "recurrence" | null
  >(null);
  const [kind, setKind] = useState<"income" | "expense">("expense");
  const [frequency, setFrequency] = useState<
    "one_time" | "weekly" | "monthly" | "yearly"
  >("monthly");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(ecuadorToday());
  const [dayOfMonth, setDayOfMonth] = useState("1");
  const [dayOfWeek, setDayOfWeek] = useState("1");
  const [categoryId, setCategoryId] = useState("");
  const [notes, setNotes] = useState("");
  const [borrowerName, setBorrowerName] = useState("");
  const [reminderOn, setReminderOn] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [budgetDrafts, setBudgetDrafts] = useState<Record<string, string>>({});
  const [allGroups, setAllGroups] = useState<
    { id: string; name: string; linked: boolean }[]
  >([]);
  const [groupId, setGroupId] = useState("");
  const [groupError, setGroupError] = useState("");
  const [actionModal, setActionModal] = useState<{
    type: "loanPayment" | "postponeLoan" | "postponeObligation";
    id: string;
    outstanding?: string;
  } | null>(null);
  const [actionAmount, setActionAmount] = useState("");
  const [actionDate, setActionDate] = useState(ecuadorToday());
  const [actionNotes, setActionNotes] = useState("");
  const [actionRequestId, setActionRequestId] = useState("");
  const [actionDays, setActionDays] = useState("3");
  const [confirmAction, setConfirmAction] = useState<{
    type: "unlink" | "remove" | "deactivateRecurrence";
    id?: string;
  } | null>(null);
  useEffect(() => {
    if (!open && !actionModal) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const focusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input, select, textarea, [tabindex="0"]',
        ) || [],
      );
    focusable()
      .find((el) => el.tagName === "INPUT")
      ?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        setOpen(null);
        setActionModal(null);
      }
      if (event.key === "Tab") {
        const elements = focusable();
        const first = elements[0];
        const last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [open, actionModal, saving]);
  useEffect(() => {
    params.then((v) => setUserId(v.userId));
  }, [params]);
  useEffect(() => {
    if (!data) return;
    setBudgetDrafts(
      Object.fromEntries(
        data.budgets.map((budget) => [budget.category_id, String(budget.amount)]),
      ),
    );
  }, [data]);
  const load = async () => {
    if (!userId) return;
    const sequence = ++requestSequence.current;
    setLoadError("");
    setRefreshing(true);
    try {
      const res = await fetch(`/api/admin/personal/${userId}?month=${month}`);
      if (!res.ok) throw new Error("No se pudo cargar la gestión personal.");
      const next = await res.json();
      if (sequence === requestSequence.current) setData(next);
    } catch {
      if (sequence === requestSequence.current)
        setLoadError(
          "No se pudo cargar la gestión personal. Revisa tu conexión e intenta nuevamente.",
        );
    } finally {
      if (sequence === requestSequence.current) setRefreshing(false);
    }
  };
  const shiftMonth = (delta: number) => {
    const [year, mon] = month.split("-").map(Number);
    const next = new Date(year, mon - 1 + delta, 1);
    setMonth(
      `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`,
    );
  };
  const monthLabel = new Date(`${month}-01T12:00:00`).toLocaleDateString(
    "es-EC",
    { month: "long", year: "numeric" },
  );
  useEffect(() => {
    load();
  }, [userId, month]);
  useEffect(() => {
    if (userId)
      fetch(`/api/admin/personal/${userId}/groups`)
        .then((r) => (r.ok ? r.json() : []))
        .then(setAllGroups)
        .catch(() => setAllGroups([]));
  }, [userId, data?.linked_groups?.length]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    const endpoint =
      open === "loan"
        ? `/api/admin/personal/${userId}/loans`
        : open === "obligation"
          ? `/api/admin/personal/${userId}/obligations`
          : open === "recurrence"
            ? `/api/admin/personal/${userId}/recurrences`
            : `/api/admin/personal/${userId}/transactions`;
    const payload =
      open === "loan"
        ? {
            borrowerName,
            amount: Number(amount),
            lentOn: occurredOn,
            reminderOn: reminderOn || undefined,
            description: description || undefined,
          }
        : open === "obligation"
          ? {
              kind: "expense",
              frequency,
              description,
              amount: Number(amount),
              dueOn: occurredOn,
              dayOfMonth: ["monthly", "yearly"].includes(frequency)
                ? Number(dayOfMonth)
                : undefined,
              dayOfWeek: frequency === "weekly" ? Number(dayOfWeek) : undefined,
              categoryId: categoryId || undefined,
            }
          : open === "recurrence"
            ? {
                kind,
                frequency,
                description,
                amount: Number(amount),
                startOn: occurredOn,
                dayOfMonth:
                  frequency === "weekly" ? undefined : Number(dayOfMonth),
                dayOfWeek:
                  frequency === "weekly" ? Number(dayOfWeek) : undefined,
                categoryId: categoryId || undefined,
              }
            : {
                kind,
                description,
                amount: Number(amount),
                occurredOn,
                categoryId: categoryId || undefined,
                notes: notes || undefined,
              };
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setSaving(false);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(
          Array.isArray(body.message)
            ? body.message[0]
            : body.message || "No se pudo guardar.",
        );
        return;
      }
      setOpen(null);
      setDescription("");
      setAmount("");
      setCategoryId("");
      setNotes("");
      setBorrowerName("");
      setReminderOn("");
      await load();
    } catch {
      setError("No se pudo guardar. Revisa tu conexión e intenta nuevamente.");
    } finally {
      setSaving(false);
    }
  };
  const addLoanPayment = (loanId: string, outstanding: string) => {
    setActionAmount("");
    setActionDate(ecuadorToday());
    setActionNotes("");
    setActionRequestId(crypto.randomUUID());
    setActionModal({ type: "loanPayment", id: loanId, outstanding });
  };
  const postponeLoan = (loanId: string) => {
    setActionDays("3");
    setActionModal({ type: "postponeLoan", id: loanId });
  };
  const confirmObligation = async (id: string) => {
    if (saving) return;
    const dueOn = data?.obligations.find(
      (obligation) => obligation.id === id,
    )?.due_on;
    if (!dueOn) {
      toast.error("No se encontró el vencimiento que deseas confirmar.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(
        `/api/admin/personal/${userId}/obligations/${id}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dueOn: String(dueOn).slice(0, 10) }),
        },
      );
      if (!res.ok) {
        const result = await res.json().catch(() => ({}));
        throw new Error(
          Array.isArray(result.message)
            ? result.message.join(" ")
            : result.message || "No se pudo confirmar el pago.",
        );
      }
      toast.success("Pago confirmado.");
      await load();
    } catch (caught) {
      toast.error(
        caught instanceof Error
          ? caught.message
          : "No se pudo confirmar el pago.",
      );
    } finally {
      setSaving(false);
    }
  };
  const postponeObligation = (id: string) => {
    setActionDays("3");
    setActionModal({ type: "postponeObligation", id });
  };
  const categories =
    data?.categories.filter(
      (c) => c.kind === (open === "obligation" ? "expense" : kind),
    ) || [];
  const linkGroup = async () => {
    setGroupError("");
    if (!groupId) return;
    const res = await fetch(`/api/admin/personal/${userId}/groups`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setGroupError(body.message || "No se pudo vincular el grupo.");
      return;
    }
    setGroupId("");
    await load();
  };
  const unlinkGroup = (id: string) => setConfirmAction({ type: "unlink", id });
  const removeProfile = () => setConfirmAction({ type: "remove" });
  const runConfirmedAction = async () => {
    if (!confirmAction) return;
    const res =
      confirmAction.type === "unlink"
        ? await fetch(
            `/api/admin/personal/${userId}/groups/${confirmAction.id}/unlink`,
            { method: "POST" },
          )
        : confirmAction.type === "deactivateRecurrence"
          ? await fetch(
              `/api/admin/personal/${userId}/recurrences/${confirmAction.id}/deactivate`,
              { method: "POST" },
            )
          : await fetch(`/api/admin/personal/${userId}/remove`, {
              method: "POST",
            });
    if (!res.ok) {
      toast.error("No se pudo completar la acción.");
      return;
    }
    const type = confirmAction.type;
    setConfirmAction(null);
    if (type === "remove") window.location.href = "/admin/personal";
    else {
      toast.success(
        type === "deactivateRecurrence"
          ? "Planificación desactivada."
          : "Grupo desvinculado.",
      );
      await load();
    }
  };
  const submitActionModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!actionModal) return;
    const isPayment = actionModal.type === "loanPayment";
    const days = Number(actionDays);
    if (!isPayment && (!Number.isInteger(days) || days < 1 || days > 365)) {
      toast.error("Ingresa una cantidad válida de días.");
      return;
    }
    const payment = Math.round(Number(actionAmount) * 100) / 100;
    if (
      isPayment &&
      (!Number.isFinite(payment) ||
        payment <= 0 ||
        payment > Number(actionModal.outstanding))
    ) {
      toast.error("Ingresa un abono válido dentro del saldo pendiente.");
      return;
    }
    setSaving(true);
    try {
      const endpoint = isPayment
        ? `/api/admin/personal/${userId}/loans/${actionModal.id}/payments`
        : actionModal.type === "postponeLoan"
          ? `/api/admin/personal/${userId}/loans/${actionModal.id}/postpone`
          : `/api/admin/personal/${userId}/obligations/${actionModal.id}/postpone`;
      const body = isPayment
        ? {
            amount: payment,
            paidOn: actionDate,
            notes: actionNotes.trim() || undefined,
            requestId: actionRequestId,
          }
        : { days };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const result = await res.json().catch(() => ({}));
        throw new Error(
          Array.isArray(result.message)
            ? result.message.join(" ")
            : result.message || "No se pudo guardar.",
        );
      }
      toast.success(
        isPayment ? "Abono registrado." : "Recordatorio pospuesto.",
      );
      setActionModal(null);
      await load();
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "No se pudo guardar.",
      );
    } finally {
      setSaving(false);
    }
  };
  const saveBudget = async (categoryId: string) => {
    const amount = Math.round(Number(budgetDrafts[categoryId]) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Ingresa un presupuesto mayor que cero.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/personal/${userId}/budgets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId, period: month, amount }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || "No se pudo guardar el presupuesto.");
      }
      toast.success("Presupuesto mensual guardado.");
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "No se pudo guardar el presupuesto.");
    } finally {
      setSaving(false);
    }
  };
  const today = ecuadorToday();
  const obligations =
    data?.obligations.filter((o) => o.kind === "expense") || [];
  const attention = obligations.filter((o) => o.due_on.slice(0, 10) <= today);
  const dueLoans = data?.loans.filter((l) => l.reminder_due) || [];
  const pendingTotal = obligations.reduce(
    (sum, o) => sum + Number(o.amount),
    0,
  );
  const loanTotal =
    data?.loans.reduce((sum, l) => sum + Number(l.outstanding_amount), 0) || 0;
  const forecast = personalForecast(data?.recurrences || [], month);
  const commitmentsThisMonth = obligations
    .filter((obligation) => obligation.due_on.slice(0, 7) === month)
    .map((obligation) => ({
      date: obligation.due_on.slice(0, 10),
      kind: obligation.kind,
      amount: Number(obligation.amount),
      description: obligation.description,
      source: "Compromiso",
    }));
  const forecastAgenda = [
    ...forecast.occurrences.map((item) => ({ ...item, source: "Proyección" })),
    ...commitmentsThisMonth,
  ].sort((a, b) => a.date.localeCompare(b.date) || a.description.localeCompare(b.description));
  const committedExpense = commitmentsThisMonth.reduce(
    (sum, item) => sum + item.amount,
    0,
  );
  const expectedExpense = forecast.expense + committedExpense;
  const expectedNet = forecast.income - expectedExpense;
  const actualNet = data
    ? Number(data.summary.income) -
      Number(data.summary.expense) -
      Number(data.summary.loaned) +
      Number(data.summary.loan_recovered)
    : 0;
  const expenseCategories = data?.categories.filter((category) => category.kind === "expense") || [];
  const budgetByCategory = new Map(data?.budgets.map((budget) => [budget.category_id, Number(budget.amount)]) || []);
  const spentByCategory = new Map<string, number>();
  for (const transaction of data?.transactions || []) {
    if (transaction.kind !== "expense" || transaction.loan_id || !transaction.category_id) continue;
    spentByCategory.set(
      transaction.category_id,
      (spentByCategory.get(transaction.category_id) || 0) + Number(transaction.amount),
    );
  }
  const totalBudget = [...budgetByCategory.values()].reduce((sum, amount) => sum + amount, 0);
  const categorizedExpense = [...spentByCategory.values()].reduce((sum, amount) => sum + amount, 0);
  const begin = (
    type: "transaction" | "obligation" | "loan" | "recurrence",
  ) => {
    setDescription("");
    setAmount("");
    setCategoryId("");
    setNotes("");
    setBorrowerName("");
    setReminderOn("");
    setError("");
    setOccurredOn(today);
    setDayOfMonth(String(Number(today.slice(8))));
    setKind("expense");
    setFrequency("monthly");
    setOpen(type);
  };
  const registerPlannedMovement = (recurrence: Recurrence) => {
    begin("transaction");
    setKind(recurrence.kind);
    setDescription(recurrence.description);
    setAmount(recurrence.amount);
  };
  const monthNavigation = (
    <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-3 sm:px-5">
      <button
        aria-label="Mes anterior"
        onClick={() => shiftMonth(-1)}
        className={quietButton}
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <div className="text-center">
        <p
          aria-live="polite"
          className="flex items-center justify-center gap-2 font-bold capitalize text-slate-800"
        >
          <CalendarDays className="h-5 w-5 text-emerald-600" />
          {monthLabel}
          {refreshing && (
            <span className="text-xs font-normal">Actualizando…</span>
          )}
        </p>
        {month !== today.slice(0, 7) && (
          <button
            className="mt-1 text-xs font-semibold text-emerald-700"
            onClick={() => setMonth(today.slice(0, 7))}
          >
            Volver al mes actual
          </button>
        )}
      </div>
      <button
        aria-label="Mes siguiente"
        onClick={() => shiftMonth(1)}
        className={quietButton}
      >
        <ChevronRight className="h-5 w-5" />
      </button>
    </div>
  );
  const paymentRows = (items: Obligation[]) =>
    items.length ? (
      <div className="divide-y divide-slate-100">
        {items.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center gap-4 p-5">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-semibold text-slate-800">{o.description}</p>
              <p className="mt-1 text-sm text-slate-500">
                {formatDate(o.due_on)} · {frequencyLabel(o.frequency)}
              </p>
            </div>
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${o.due_on.slice(0, 10) < today ? "bg-rose-50 text-rose-700" : o.due_on.slice(0, 10) === today ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}
            >
              {o.due_on.slice(0, 10) < today
                ? "Vencido"
                : o.due_on.slice(0, 10) === today
                  ? "Vence hoy"
                  : "Programado"}
            </span>
            <p className="font-bold tabular-nums text-slate-900">
              {money.format(Number(o.amount))}
            </p>
            <div className="flex gap-2">
              <button
                disabled={saving}
                onClick={() => setPaymentConfirm(o)}
                className={primaryButton}
              >
                Confirmar pago
              </button>
              <button
                disabled={saving}
                onClick={() => postponeObligation(o.id)}
                className={quietButton}
              >
                Posponer
              </button>
            </div>
          </div>
        ))}
      </div>
    ) : (
      <Empty text="No hay pagos en esta vista." />
    );
  const transactionRows = (items: Transaction[]) =>
    data?.month !== month ? (
      <Empty text="Cargando movimientos del mes…" />
    ) : items.length ? (
      <div className="divide-y divide-slate-100">
        {items.map((t) => (
          <div key={t.id} className="flex items-center gap-3 p-5">
            <span
              className={`rounded-xl p-2 ${t.kind === "income" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}
            >
              {t.kind === "income" ? (
                <ArrowUpCircle className="h-5 w-5" />
              ) : (
                <ArrowDownCircle className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-800">{t.description}</p>
              <p className="mt-1 text-sm text-slate-500">
                {t.loan_id
                  ? "Préstamo entregado"
                  : t.repayment_loan_id
                    ? "Abono recibido"
                    : t.obligation_id
                      ? "Pago confirmado"
                      : t.category_name ||
                        (t.kind === "income" ? "Ingreso" : "Gasto")}{" "}
                · {formatDate(t.occurred_on)}
              </p>
              {t.notes && (
                <p className="mt-1 text-sm text-slate-500">{t.notes}</p>
              )}
            </div>
            <p
              className={`shrink-0 font-bold tabular-nums ${t.kind === "income" ? "text-emerald-700" : "text-rose-700"}`}
            >
              {t.kind === "income" ? "+" : "−"}
              {money.format(Number(t.amount))}
            </p>
          </div>
        ))}
      </div>
    ) : (
      <Empty text="No hay movimientos registrados para este mes y filtro." />
    );
  return (
    <div className="min-h-screen bg-[#f8fafc] font-sans">
      <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} />
      <main
        className={`min-w-0 flex-1 pt-16 transition-all duration-300 lg:pt-0 ${collapsed ? "lg:ml-[80px]" : "lg:ml-[280px]"}`}
      >
        <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8 sm:py-8">
          <Link
            href="/admin/personal"
            className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Gestión personal
          </Link>
          {loadError ? (
            <section className={panel}>
              <Empty text={loadError} />
              <div className="pb-5 text-center">
                <button onClick={load} className={primaryButton}>
                  Reintentar
                </button>
              </div>
            </section>
          ) : !data ? (
            <div
              className="space-y-5 animate-pulse"
              aria-label="Cargando gestión personal"
            >
              <div className="h-16 w-2/3 rounded-2xl bg-slate-200" />
              <div className="h-48 rounded-3xl bg-slate-200" />
            </div>
          ) : (
            <>
              <header className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-widest text-emerald-600">
                    Economía personal
                  </p>
                  <h1 className="text-3xl font-black tracking-tight text-slate-800">
                    {[
                      data.profile.first_name,
                      data.profile.middle_name,
                      data.profile.last_name,
                      data.profile.second_last_name,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  </h1>
                  <p className="mt-2 text-sm text-slate-500">
                    Tu dinero, tus compromisos y tus cobros en un solo lugar.
                  </p>
                </div>
                <details className="relative">
                  <summary
                    className={`${quietButton} cursor-pointer list-none border border-slate-200 bg-white`}
                  >
                    Opciones de gestión
                  </summary>
                  <div className="absolute right-0 z-20 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                    <button
                      onClick={() => setShowLinks(!showLinks)}
                      className="w-full rounded-xl p-3 text-left text-sm text-slate-700"
                    >
                      Administrar capital vinculado
                    </button>
                    <button
                      onClick={removeProfile}
                      className="w-full rounded-xl p-3 text-left text-sm text-rose-700"
                    >
                      Eliminar gestión personal
                    </button>
                  </div>
                </details>
              </header>
              <nav
                aria-label="Secciones de gestión personal"
                className="flex gap-1 overflow-x-auto border-b border-slate-200"
              >
                {(
                  [
                    ["summary", "Resumen"],
                    ["recurring", "Recurrentes"],
                    ["loans", "Por cobrar"],
                    ["transactions", "Movimientos"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => {
                      setTab(id);
                      setSearch("");
                    }}
                    aria-current={tab === id ? "page" : undefined}
                    className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm font-bold transition ${tab === id ? "border-emerald-600 text-emerald-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              {showLinks && (
                <section className={panel}>
                  <SectionTitle
                    title="Administrar capital vinculado"
                    subtitle="Los valores de los grupos se consultan en su reporte financiero."
                  />
                  <div className="flex flex-wrap gap-3 p-5">
                    <select
                      aria-label="Grupo para vincular"
                      value={groupId}
                      onChange={(e) => setGroupId(e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-800"
                    >
                      <option value="">Seleccionar grupo</option>
                      {allGroups
                        .filter((g) => !g.linked)
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                    </select>
                    <button
                      onClick={linkGroup}
                      disabled={!groupId}
                      className={primaryButton}
                    >
                      Vincular
                    </button>
                  </div>
                  {groupError && (
                    <p className="px-5 pb-4 text-sm text-rose-700">
                      {groupError}
                    </p>
                  )}
                  {data.linked_groups.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between gap-3 border-t border-slate-100 p-5"
                    >
                      <span className="text-sm font-semibold">{g.name}</span>
                      <button
                        onClick={() => unlinkGroup(g.id)}
                        className="text-sm font-semibold text-rose-700"
                      >
                        Desvincular
                      </button>
                    </div>
                  ))}
                </section>
              )}
              {tab === "summary" && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-bold text-slate-800">
                      Situación actual{" "}
                      <span className="ml-2 text-sm font-normal text-slate-500">
                        {formatDate(today)}
                      </span>
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => begin("transaction")}
                        className={primaryButton}
                      >
                        <Plus className="h-4 w-4" />
                        Movimiento
                      </button>
                      <button
                        onClick={() => begin("obligation")}
                        className={quietButton}
                      >
                        Nuevo pago
                      </button>
                      <button
                        onClick={() => begin("loan")}
                        className={quietButton}
                      >
                        Nuevo préstamo
                      </button>
                    </div>
                  </div>
                  <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr]">
                    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 p-6 text-white shadow-xl shadow-slate-900/10">
                      <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-emerald-500/20 blur-3xl" />
                      <p className="relative text-xs font-bold uppercase tracking-widest text-emerald-300">
                        Dinero personal disponible
                      </p>
                      <p className="relative mt-5 text-4xl font-black tracking-tight tabular-nums">
                        {money.format(data.summary.personal_balance)}
                      </p>
                      <details className="relative mt-4 text-sm text-slate-300">
                        <summary className="cursor-pointer">
                          Ver composición del saldo
                        </summary>
                        <p className="mt-2">
                          Saldo inicial:{" "}
                          {money.format(Number(data.profile.opening_balance))}.
                          Movimientos netos hasta hoy:{" "}
                          {money.format(
                            data.summary.personal_balance -
                              Number(data.profile.opening_balance),
                          )}
                          .
                        </p>
                      </details>
                    </div>
                    <button
                      onClick={() => setTab("recurring")}
                      className="text-left"
                    >
                      <Card
                        label="Por pagar"
                        value={money.format(pendingTotal)}
                        icon={<CalendarDays className="h-5 w-5" />}
                        tone="rose"
                      />
                      <p className="mt-2 px-2 text-xs text-slate-500">
                        {obligations.length} próximos pagos pendientes · Ver
                        pagos →
                      </p>
                    </button>
                    <button
                      onClick={() => setTab("loans")}
                      className="text-left"
                    >
                      <Card
                        label="Por cobrar"
                        value={money.format(loanTotal)}
                        icon={<Wallet className="h-5 w-5" />}
                        tone="violet"
                      />
                      <p className="mt-2 px-2 text-xs text-slate-500">
                        {data.loans.length}{" "}
                        {data.loans.length === 1
                          ? "préstamo activo"
                          : "préstamos activos"}{" "}
                        · Ver cobros →
                      </p>
                    </button>
                  </div>
                  <section className={panel}>
                    {monthNavigation}
                    <SectionTitle
                      title="Panorama proyectado"
                      subtitle="Calculado a partir de tus reglas recurrentes y compromisos con vencimiento en este mes. Es una guía: no registra ni modifica dinero."
                    />
                    <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
                      <Card
                        label="Ingresos previstos"
                        value={money.format(forecast.income)}
                        icon={<ArrowUpCircle className="h-5 w-5" />}
                        tone="emerald"
                      />
                      <Card
                        label="Gastos previstos"
                        value={money.format(forecast.expense)}
                        icon={<ArrowDownCircle className="h-5 w-5" />}
                        tone="rose"
                      />
                      <Card
                        label="Compromisos del mes"
                        value={money.format(committedExpense)}
                        icon={<CalendarDays className="h-5 w-5" />}
                        tone="blue"
                      />
                      <Card
                        label="Neto esperado"
                        value={money.format(expectedNet)}
                        icon={<Wallet className="h-5 w-5" />}
                        tone={expectedNet >= 0 ? "emerald" : "rose"}
                      />
                    </div>
                    <div className="border-t border-slate-100 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-bold text-slate-800">Agenda del mes</h3>
                          <p className="mt-1 text-sm text-slate-500">
                            Proyecciones y próximos compromisos; registra o confirma cada valor cuando ocurra.
                          </p>
                        </div>
                        <button
                          onClick={() => setTab("recurring")}
                          className="text-sm font-bold text-emerald-700"
                        >
                          Gestionar recurrentes →
                        </button>
                      </div>
                      {forecastAgenda.length ? (
                        <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100">
                          {forecastAgenda.slice(0, 5).map((item, index) => (
                            <div
                              key={`${item.source}-${item.description}-${item.date}-${index}`}
                              className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"
                            >
                              <span className="w-20 text-slate-500">{formatDate(item.date)}</span>
                              <span className="min-w-0 flex-1 font-semibold text-slate-700">{item.description}</span>
                              <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">{item.source}</span>
                              <strong className={item.kind === "income" ? "text-emerald-700" : "text-rose-700"}>
                                {item.kind === "income" ? "+" : "−"}{money.format(item.amount)}
                              </strong>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-4 text-sm text-slate-500">
                          No hay valores recurrentes ni compromisos agendados para este mes.
                        </p>
                      )}
                      {data.month === month && (
                        <p className="mt-4 text-xs text-slate-500">
                          Movimientos reales netos registrados en el mes: <strong className="text-slate-700">{money.format(actualNet)}</strong>. Incluye movimientos puntuales, préstamos y abonos, por lo que puede diferir de esta proyección.
                        </p>
                      )}
                    </div>
                  </section>
                  <section className={panel}>
                    <SectionTitle
                      title="Presupuesto por categoría"
                      subtitle="Define un límite para este mes y compáralo con los gastos confirmados. Es una meta de control; no modifica el saldo."
                      extra={
                        <span className="text-sm font-bold text-slate-700">
                          {money.format(categorizedExpense)} / {totalBudget ? money.format(totalBudget) : "Sin presupuesto"}
                        </span>
                      }
                    />
                    <div className="divide-y divide-slate-100">
                      {expenseCategories.map((category) => {
                        const budget = budgetByCategory.get(category.id) || 0;
                        const spent = spentByCategory.get(category.id) || 0;
                        const percentage = budget ? Math.min(100, (spent / budget) * 100) : 0;
                        const exceeded = budget > 0 && spent > budget;
                        return (
                          <div key={category.id} className="p-5">
                            <div className="flex flex-wrap items-center gap-3">
                              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: category.color }} />
                              <p className="min-w-32 flex-1 font-semibold text-slate-800">{category.name}</p>
                              <span className={exceeded ? "text-sm font-bold text-rose-700" : "text-sm font-semibold text-slate-600"}>
                                {money.format(spent)} gastado
                              </span>
                              <label className="flex items-center gap-2 text-sm text-slate-500">
                                Límite
                                <input
                                  aria-label={`Presupuesto de ${category.name}`}
                                  min="0.01"
                                  step="0.01"
                                  type="number"
                                  value={budgetDrafts[category.id] || ""}
                                  onChange={(event) => setBudgetDrafts((drafts) => ({ ...drafts, [category.id]: event.target.value }))}
                                  className="w-28 rounded-lg border border-slate-200 p-2 text-right text-slate-800"
                                  placeholder="0.00"
                                />
                              </label>
                              <button
                                onClick={() => saveBudget(category.id)}
                                disabled={saving}
                                className="text-sm font-bold text-emerald-700 disabled:opacity-50"
                              >
                                Guardar
                              </button>
                            </div>
                            {budget > 0 ? (
                              <>
                                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className={exceeded ? "h-full bg-rose-500" : percentage >= 80 ? "h-full bg-amber-500" : "h-full bg-emerald-500"}
                                    style={{ width: `${percentage}%` }}
                                  />
                                </div>
                                <p className={exceeded ? "mt-2 text-xs font-semibold text-rose-700" : "mt-2 text-xs text-slate-500"}>
                                  {exceeded
                                    ? `Excedido por ${money.format(spent - budget)}.`
                                    : `Disponible: ${money.format(budget - spent)} · ${Math.round((spent / budget) * 100)}% usado.`}
                                </p>
                              </>
                            ) : (
                              <p className="mt-2 text-xs text-slate-500">Aún no has definido un límite para esta categoría.</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                  <section className={panel}>
                    <SectionTitle
                      title="Requiere atención"
                      subtitle="Pagos con plazo cumplido y recordatorios de cobro pendientes."
                      extra={
                        <span className="rounded-lg bg-amber-50 px-3 py-1 text-sm font-bold text-amber-800">
                          {attention.length + dueLoans.length}
                        </span>
                      }
                    />
                    {!attention.length && !dueLoans.length ? (
                      <Empty text="No hay acciones pendientes para hoy." />
                    ) : (
                      <>
                        {attention.length > 0 && paymentRows(attention)}
                        {dueLoans.map((l) => (
                          <div
                            key={l.id}
                            className="flex flex-wrap items-center gap-4 border-t border-slate-100 p-5"
                          >
                            <div className="flex-1">
                              <p className="font-semibold text-slate-800">
                                Cobrar a {l.borrower_name}
                              </p>
                              <p className="text-sm text-slate-500">
                                {l.description || "Préstamo personal"}
                              </p>
                            </div>
                            <strong className="text-violet-700">
                              {money.format(Number(l.outstanding_amount))}
                            </strong>
                            <button
                              onClick={() =>
                                addLoanPayment(l.id, l.outstanding_amount)
                              }
                              className={primaryButton}
                            >
                              Registrar abono
                            </button>
                            <button
                              onClick={() => postponeLoan(l.id)}
                              className={quietButton}
                            >
                              Posponer
                            </button>
                          </div>
                        ))}
                      </>
                    )}
                  </section>
                  <section className={panel}>
                    {monthNavigation}
                    <SectionTitle
                      title="Actividad del mes"
                      subtitle="Movimientos confirmados durante el período seleccionado."
                    />
                    <div className="grid grid-cols-2 gap-4 p-5 lg:grid-cols-4">
                      {[
                        [
                          "Ingresos",
                          Number(data.summary.income) -
                            Number(data.summary.loan_recovered),
                        ],
                        ["Gastos", Number(data.summary.expense)],
                        ["Préstamos entregados", Number(data.summary.loaned)],
                        [
                          "Abonos recibidos",
                          Number(data.summary.loan_recovered),
                        ],
                      ].map(([label, value]) => (
                        <div
                          key={label}
                          className="rounded-2xl border border-slate-100 p-4"
                        >
                          <p className="text-sm text-slate-500">{label}</p>
                          <p className="mt-2 text-xl font-bold tabular-nums text-slate-800">
                            {data.month === month
                              ? money.format(Number(value))
                              : "…"}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="border-t border-slate-100">
                      {transactionRows(data.transactions.slice(0, 3))}
                    </div>
                    <button
                      onClick={() => setTab("transactions")}
                      className="w-full border-t border-slate-100 p-4 text-sm font-bold text-emerald-700"
                    >
                      Ver todos los movimientos →
                    </button>
                  </section>
                  <section className={panel}>
                    <SectionTitle
                      title="Próximos vencimientos"
                      subtitle="Siguiente pago pendiente de cada obligación."
                    />
                    {paymentRows(
                      obligations
                        .filter((o) => o.due_on.slice(0, 10) > today)
                        .slice(0, 3),
                    )}
                  </section>
                  <section className={panel}>
                    <SectionTitle
                      title="Capital de grupos bajo gestión"
                      subtitle="Capital vinculado actual, separado del dinero personal."
                      extra={
                        <span className="font-bold text-slate-800">
                          {money.format(data.summary.linked_capital)}
                        </span>
                      }
                    />
                    {data.linked_groups.map((g) => (
                      <div
                        key={g.id}
                        className="flex flex-wrap justify-between gap-3 border-b border-slate-100 px-5 py-4"
                      >
                        <Link
                          href={`/admin/groups/${g.slug || g.id}?tab=reportes`}
                          className="text-sm font-semibold text-emerald-700"
                        >
                          {g.name} ↗
                        </Link>
                        <strong className="text-sm text-slate-700">
                          {money.format(g.capital_available)}
                        </strong>
                      </div>
                    ))}
                    <div className="flex flex-wrap justify-between gap-3 bg-slate-50 p-5">
                      <div>
                        <p className="font-bold text-slate-800">
                          Total bajo gestión
                        </p>
                        <p className="text-sm text-slate-500">
                          Dinero personal + capital de grupos vinculados
                        </p>
                      </div>
                      <p className="text-xl font-bold text-slate-800">
                        {money.format(data.summary.balance)}
                      </p>
                    </div>
                  </section>
                </>
              )}
              {tab === "recurring" && (
                <section className={panel}>
                  <SectionTitle
                    title="Recurrentes y compromisos"
                    subtitle="Aquí programas pagos, sueldos y otros valores repetitivos. El saldo cambia solo al confirmar el movimiento real."
                    extra={
                      <button
                        onClick={() => begin("obligation")}
                        className={primaryButton}
                      >
                        <Plus className="h-4 w-4" />
                        Nuevo pago pendiente
                      </button>
                    }
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
                    <div className="flex gap-2">
                      {[
                        ["pending", "Pendientes"],
                        ["overdue", "Vencidos"],
                        ["confirmed", "Confirmados"],
                      ].map(([id, label]) => (
                        <button
                          key={id}
                          onClick={() => setPaymentFilter(id)}
                          className={`${quietButton} ${paymentFilter === id ? "bg-emerald-50 text-emerald-700" : ""}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <p className="text-sm text-slate-500">
                      Total pendiente{" "}
                      <strong className="ml-2 text-lg text-slate-800">
                        {money.format(pendingTotal)}
                      </strong>
                    </p>
                  </div>
                  {paymentFilter === "confirmed" ? (
                    <>
                      {monthNavigation}
                      {transactionRows(
                        data.transactions.filter((t) => t.obligation_id),
                      )}
                    </>
                  ) : (
                    paymentRows(
                      paymentFilter === "overdue"
                        ? obligations.filter(
                            (o) => o.due_on.slice(0, 10) < today,
                          )
                        : obligations,
                    )
                  )}
                  <p className="border-t border-slate-100 p-4 text-xs text-slate-500">
                    El total incluye el próximo vencimiento registrado de cada
                    obligación; las siguientes repeticiones aún no están
                    incluidas.
                  </p>
                </section>
              )}
              {tab === "loans" && (
                <section className={panel}>
                  <SectionTitle
                    title="Dinero por cobrar"
                    subtitle="Capital entregado, abonos recibidos y saldo por recuperar."
                    extra={
                      <button
                        onClick={() => begin("loan")}
                        className={primaryButton}
                      >
                        <Plus className="h-4 w-4" />
                        Registrar préstamo
                      </button>
                    }
                  />
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 p-5">
                    <input
                      aria-label="Buscar deudor o concepto"
                      placeholder="Buscar persona o concepto"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-800"
                    />
                    <p className="text-sm text-slate-500">
                      Saldo total{" "}
                      <strong className="ml-2 text-lg text-violet-700">
                        {money.format(loanTotal)}
                      </strong>
                    </p>
                  </div>
                  {data.loans
                    .filter((l) =>
                      `${l.borrower_name} ${l.description || ""}`
                        .toLocaleLowerCase()
                        .includes(search.toLocaleLowerCase()),
                    )
                    .map((l) => {
                      const paid =
                        Number(l.original_amount) -
                        Number(l.outstanding_amount);
                      const percent =
                        Number(l.original_amount) > 0
                          ? Math.min(
                              100,
                              Math.max(
                                0,
                                (paid / Number(l.original_amount)) * 100,
                              ),
                            )
                          : 0;
                      return (
                        <div
                          key={l.id}
                          className="space-y-4 border-b border-slate-100 p-5 sm:p-6"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div>
                              <p className="text-lg font-bold text-slate-800">
                                {l.borrower_name}
                              </p>
                              <p className="mt-1 text-sm text-slate-500">
                                {l.description || "Préstamo personal"} ·
                                Entregado {formatDate(l.lent_on)}
                              </p>
                            </div>
                            <span
                              className={`rounded-lg px-3 py-1 text-xs font-semibold ${l.reminder_due ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}
                            >
                              {l.reminder_due
                                ? "Recordatorio pendiente"
                                : "Sin recordatorio pendiente"}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 gap-3 text-sm min-[420px]:grid-cols-3">
                            <div>
                              <p className="text-slate-500">Original</p>
                              <p className="mt-1 font-semibold">
                                {money.format(Number(l.original_amount))}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">Abonado</p>
                              <p className="mt-1 font-semibold text-emerald-700">
                                {money.format(paid)}
                              </p>
                            </div>
                            <div className="min-[420px]:text-right">
                              <p className="text-slate-500">Por recuperar</p>
                              <p className="mt-1 text-lg font-bold text-violet-700">
                                {money.format(Number(l.outstanding_amount))}
                              </p>
                            </div>
                          </div>
                          <div
                            role="progressbar"
                            aria-label="Capital recuperado"
                            aria-valuenow={Math.round(percent)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="h-1.5 overflow-hidden rounded-full bg-violet-50"
                          >
                            <div
                              className="h-full rounded-full bg-violet-500"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="text-xs text-slate-500">
                              {l.reminder_on
                                ? `Recordatorio desde ${formatDate(l.reminder_on)}`
                                : "Ciclo de recordatorios: 10, 20 y último día del mes"}
                            </p>
                            <div className="flex gap-2">
                              <button
                                onClick={() =>
                                  addLoanPayment(l.id, l.outstanding_amount)
                                }
                                className={primaryButton}
                              >
                                Registrar abono
                              </button>
                              <button
                                onClick={() => postponeLoan(l.id)}
                                className={quietButton}
                              >
                                Posponer
                              </button>
                            </div>
                          </div>
                          <details className="rounded-xl bg-slate-50 p-4">
                            <summary className="cursor-pointer text-sm font-semibold text-slate-600">
                              Historial de abonos ({l.payments.length})
                            </summary>
                            {l.payments.length ? (
                              l.payments.map((p) => (
                                <div
                                  key={p.id}
                                  className="mt-3 flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-3 text-sm"
                                >
                                  <span>
                                    {formatDate(p.paid_on)}
                                    {p.notes ? ` · ${p.notes}` : ""}
                                  </span>
                                  <strong className="text-emerald-700">
                                    {money.format(Number(p.amount))}
                                  </strong>
                                </div>
                              ))
                            ) : (
                              <p className="mt-3 text-sm text-slate-500">
                                Aún no se han registrado abonos.
                              </p>
                            )}
                          </details>
                        </div>
                      );
                    })}
                  {!data.loans.some((l) =>
                    `${l.borrower_name} ${l.description || ""}`
                      .toLocaleLowerCase()
                      .includes(search.toLocaleLowerCase()),
                  ) && <Empty text="No hay préstamos activos que coincidan." />}
                </section>
              )}
              {tab === "recurring" && (
                <section className={panel}>
                  <SectionTitle
                    title="Proyecciones de ingresos y gastos"
                    subtitle="Úsalas para anticipar valores repetitivos. Registra el movimiento real cuando ocurra."
                    extra={
                      <button
                        onClick={() => begin("recurrence")}
                        className={primaryButton}
                      >
                        <Plus className="h-4 w-4" />
                        Nueva proyección
                      </button>
                    }
                  />
                  {data.recurrences.length ? (
                    <div className="divide-y divide-slate-100">
                      {data.recurrences.map((recurrence) => (
                        <div
                          key={recurrence.id}
                          className="flex flex-wrap items-center justify-between gap-4 p-5"
                        >
                          <div>
                            <p className="font-semibold text-slate-800">
                              {recurrence.description}
                            </p>
                            <p className="mt-1 text-sm text-slate-500">
                              {recurrence.kind === "income"
                                ? "Ingreso"
                                : "Gasto"}
                              {recurrence.category_name
                                ? ` · ${recurrence.category_name}`
                                : ""}
                              {` · ${frequencyLabel(recurrence.frequency)}`}
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              Desde {formatDate(recurrence.start_on)}
                            </p>
                          </div>
                          <div className="flex items-center gap-4">
                            <strong
                              className={
                                recurrence.kind === "income"
                                  ? "text-emerald-700"
                                  : "text-rose-700"
                              }
                            >
                              {recurrence.kind === "income" ? "+" : "−"}
                              {money.format(Number(recurrence.amount))}
                            </strong>
                            <button
                              onClick={() =>
                                registerPlannedMovement(recurrence)
                              }
                              className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                            >
                              Registrar ahora
                            </button>
                            <button
                              onClick={() =>
                                setConfirmAction({
                                  type: "deactivateRecurrence",
                                  id: recurrence.id,
                                })
                              }
                              className="text-sm font-semibold text-slate-600 hover:text-rose-700"
                            >
                              Desactivar
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <Empty text="No hay recurrencias planificadas. Puedes registrar una sin afectar el saldo." />
                  )}
                  <div className="border-t border-slate-100">
                    <div className="p-5">
                      <h3 className="font-bold text-slate-800">
                        Historial de planificación
                      </h3>
                      <p className="mt-1 text-sm text-slate-500">
                        Creaciones y desactivaciones conservadas para auditoría.
                      </p>
                    </div>
                    {data.recurrence_history.length ? (
                      <div className="divide-y divide-slate-100">
                        {data.recurrence_history.map((event) => (
                          <div
                            key={event.id}
                            className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm"
                          >
                            <div>
                              <p className="font-semibold text-slate-800">
                                {event.event_type === "created"
                                  ? "Regla creada"
                                  : "Regla desactivada"}
                                {` · ${event.description}`}
                              </p>
                              <p className="mt-1 text-slate-500">
                                {event.actor_name || "Administrador"} ·{" "}
                                {formatDateTime(event.occurred_at)}
                              </p>
                            </div>
                            <span className="font-semibold text-slate-700">
                              {event.kind === "income" ? "+" : "−"}
                              {money.format(Number(event.amount))}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="px-5 pb-5 text-sm text-slate-500">
                        Aún no hay eventos de planificación.
                      </p>
                    )}
                  </div>
                </section>
              )}
              {tab === "transactions" && (
                <section className={panel}>
                  <SectionTitle
                    title="Movimientos"
                    subtitle="Historial de ingresos, gastos, préstamos y abonos registrados."
                    extra={
                      <button
                        onClick={() => begin("transaction")}
                        className={primaryButton}
                      >
                        <Plus className="h-4 w-4" />
                        Registrar movimiento
                      </button>
                    }
                  />
                  {monthNavigation}
                  <div className="flex flex-wrap gap-3 border-b border-slate-100 p-5">
                    <input
                      aria-label="Buscar movimientos"
                      placeholder="Buscar descripción"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white p-3 text-sm"
                    />
                    <select
                      aria-label="Tipo de movimiento"
                      value={movementFilter}
                      onChange={(e) => setMovementFilter(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white p-3 text-sm"
                    >
                      <option value="all">Todos los movimientos</option>
                      <option value="income">Ingresos</option>
                      <option value="expense">Gastos</option>
                      <option value="loan">Préstamos entregados</option>
                      <option value="repayment">Abonos recibidos</option>
                    </select>
                  </div>
                  {transactionRows(
                    data.transactions.filter(
                      (t) =>
                        t.description
                          .toLocaleLowerCase()
                          .includes(search.toLocaleLowerCase()) &&
                        (movementFilter === "all" ||
                          (movementFilter === "loan" && t.loan_id) ||
                          (movementFilter === "repayment" &&
                            t.repayment_loan_id) ||
                          (movementFilter === "income" &&
                            t.kind === "income" &&
                            !t.repayment_loan_id) ||
                          (movementFilter === "expense" &&
                            t.kind === "expense" &&
                            !t.loan_id)),
                    ),
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </main>
      {open && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] p-4 flex items-center justify-center">
          <form
            onSubmit={submit}
            role="dialog"
            aria-modal="true"
            className="max-h-[90dvh] overflow-y-auto w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-2xl shadow-slate-950/30"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-emerald-600">
                  Gestión personal
                </p>
                <h2 className="mt-1 text-xl font-bold text-slate-900">
                  {open === "loan"
                    ? "Registrar dinero por cobrar"
                    : open === "transaction"
                      ? "Registrar movimiento"
                      : open === "recurrence"
                        ? "Planificar recurrencia"
                        : "Guardar pendiente"}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {open === "loan"
                    ? "Registra el capital prestado y los futuros abonos."
                    : open === "transaction"
                      ? "Confirma un ingreso o gasto realizado."
                      : open === "recurrence"
                        ? "Guarda una regla de planificación; no genera movimientos automáticamente."
                        : "Planifica una obligación y confírmala cuando se pague."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(null)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Cerrar"
              >
                ×
              </button>
            </div>
            {(open === "transaction" || open === "recurrence") && (
              <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setKind("income");
                    setCategoryId("");
                  }}
                  className={`rounded-xl px-3 py-2 text-sm font-bold ${kind === "income" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600"}`}
                >
                  Ingreso
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setKind("expense");
                    setCategoryId("");
                  }}
                  className={`rounded-xl px-3 py-2 text-sm font-bold ${kind === "expense" ? "bg-rose-600 text-white shadow-sm" : "text-slate-600"}`}
                >
                  Gasto
                </button>
              </div>
            )}
            {open === "loan" && (
              <label className="mt-5 block text-sm font-semibold text-slate-700">
                Persona que debe
                <input
                  required
                  value={borrowerName}
                  onChange={(e) => setBorrowerName(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-violet-500"
                  placeholder="Ej. María López"
                />
              </label>
            )}
            <label className="mt-5 block text-sm font-semibold text-slate-700">
              Descripción
              <input
                list="personal-descriptions"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                placeholder={
                  open === "loan"
                    ? "Ej. Préstamo para reparación"
                    : open === "obligation"
                      ? "Ej. Servicio de luz"
                      : open === "recurrence"
                        ? "Ej. Ingreso mensual"
                        : "Ej. Compra de mercado"
                }
              />
              <datalist id="personal-descriptions">
                {(data?.descriptions || []).map((d) => (
                  <option value={d} key={d} />
                ))}
              </datalist>
            </label>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="text-sm font-semibold text-slate-700">
                Monto
                <input
                  required
                  min="0.01"
                  step="0.01"
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                />
              </label>
              <label className="text-sm font-semibold text-slate-700">
                {open === "loan"
                  ? "Fecha del préstamo"
                  : open === "transaction"
                    ? "Fecha"
                    : open === "recurrence"
                      ? "Fecha de inicio"
                      : "Primer vencimiento"}
                <input
                  required
                  type="date"
                  value={occurredOn}
                  onChange={(e) => setOccurredOn(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                />
              </label>
            </div>
            {open === "loan" && (
              <label className="mt-4 block text-sm font-semibold text-slate-700">
                Recordatorio{" "}
                <span className="font-normal text-slate-400">opcional</span>
                <input
                  type="date"
                  value={reminderOn}
                  onChange={(e) => setReminderOn(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-violet-500"
                />
              </label>
            )}
            {(open === "obligation" || open === "recurrence") && (
              <>
                <label className="mt-4 block text-sm font-semibold text-slate-700">
                  Frecuencia
                  <select
                    value={frequency}
                    onChange={(e) =>
                      setFrequency(e.target.value as typeof frequency)
                    }
                    className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                  >
                    {open === "obligation" && (
                      <option value="one_time">Una vez</option>
                    )}
                    <option value="weekly">Cada semana</option>
                    <option value="monthly">Cada mes</option>
                    <option value="yearly">Cada año</option>
                  </select>
                </label>
                {frequency === "one_time" ? null : frequency === "weekly" ? (
                  <label className="mt-4 block text-sm font-semibold text-slate-700">
                    Día de la semana
                    <select
                      value={dayOfWeek}
                      onChange={(e) => setDayOfWeek(e.target.value)}
                      className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                    >
                      <option value="1">Lunes</option>
                      <option value="2">Martes</option>
                      <option value="3">Miércoles</option>
                      <option value="4">Jueves</option>
                      <option value="5">Viernes</option>
                      <option value="6">Sábado</option>
                      <option value="0">Domingo</option>
                    </select>
                  </label>
                ) : (
                  <label className="mt-4 block text-sm font-semibold text-slate-700">
                    Día del mes{" "}
                    <span className="font-normal text-slate-400">(1–31)</span>
                    <input
                      required
                      min="1"
                      max="31"
                      type="number"
                      value={dayOfMonth}
                      onChange={(e) => setDayOfMonth(e.target.value)}
                      className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                    />
                  </label>
                )}
              </>
            )}
            {open !== "loan" && (
              <label className="mt-4 block text-sm font-semibold text-slate-700">
                Categoría
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                >
                  <option value="">Sin categoría</option>
                  {categories.map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {open === "transaction" && (
              <label className="mt-4 block text-sm font-semibold text-slate-700">
                Nota{" "}
                <span className="font-normal text-slate-400">opcional</span>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-2 w-full resize-none rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                  rows={2}
                />
              </label>
            )}
            <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
              {open === "obligation"
                ? "Este pendiente no descuenta dinero hasta confirmar el pago."
                : open === "recurrence"
                  ? "Esta planificación no crea movimientos ni altera el saldo personal."
                  : `Se ${open === "loan" || kind === "expense" ? "descontarán" : "sumarán"} ${money.format(Number(amount) || 0)} del saldo personal en la fecha registrada.`}
            </p>
            {error && (
              <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
                {error}
              </p>
            )}
            <div className="mt-7 flex justify-end gap-3 border-t border-slate-100 pt-5">
              <button
                type="button"
                onClick={() => setOpen(null)}
                className="rounded-xl px-4 py-2.5 font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                disabled={saving}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 font-bold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-60"
              >
                {saving
                  ? "Guardando..."
                  : open === "loan"
                    ? "Registrar dinero por cobrar"
                    : open === "transaction"
                      ? "Registrar movimiento"
                      : open === "recurrence"
                        ? "Guardar planificación"
                        : "Guardar pendiente"}
              </button>
            </div>
          </form>
        </div>
      )}
      {actionModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setActionModal(null)}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
          />
          <form
            onSubmit={submitActionModal}
            role="dialog"
            aria-modal="true"
            className="relative max-h-[90dvh] overflow-y-auto w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setActionModal(null)}
              className="absolute right-5 top-5 rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-600">
              Gestión personal
            </p>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              {actionModal.type === "loanPayment"
                ? "Registrar abono"
                : "Posponer recordatorio"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {actionModal.type === "loanPayment"
                ? `Saldo máximo: ${money.format(Number(actionModal.outstanding))}`
                : "Elige cuántos días deseas aplazar el aviso."}
            </p>
            {actionModal.type === "loanPayment" ? (
              <>
                <div className="mt-6 grid grid-cols-2 gap-3">
                  <label className="text-sm font-semibold text-slate-700">
                    Monto
                    <input
                      autoFocus
                      required
                      min="0.01"
                      max={actionModal.outstanding}
                      step="0.01"
                      type="number"
                      value={actionAmount}
                      onChange={(e) => setActionAmount(e.target.value)}
                      className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100"
                    />
                  </label>
                  <label className="text-sm font-semibold text-slate-700">
                    Fecha del abono
                    <input
                      required
                      type="date"
                      value={actionDate}
                      onChange={(e) => setActionDate(e.target.value)}
                      className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100"
                    />
                  </label>
                </div>
                <label className="mt-4 block text-sm font-semibold text-slate-700">
                  Nota{" "}
                  <span className="font-normal text-slate-400">opcional</span>
                  <textarea
                    value={actionNotes}
                    onChange={(e) => setActionNotes(e.target.value)}
                    rows={2}
                    maxLength={2000}
                    placeholder="Ej. Transferencia recibida"
                    className="mt-2 w-full resize-none rounded-xl border border-slate-300 bg-white p-3 text-slate-900 outline-none placeholder:text-slate-400 focus:border-violet-500 focus:ring-4 focus:ring-violet-100"
                  />
                </label>
              </>
            ) : (
              <label className="mt-6 block text-sm font-semibold text-slate-700">
                Días
                <input
                  autoFocus
                  required
                  min="1"
                  max="365"
                  type="number"
                  value={actionDays}
                  onChange={(e) => setActionDays(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-300 p-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                />
              </label>
            )}
            {actionModal.type === "loanPayment" && Number(actionAmount) > 0 && (
              <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
                Este abono sumará {money.format(Number(actionAmount))} al dinero
                personal en la fecha registrada. Quedarán{" "}
                {money.format(
                  Math.max(
                    0,
                    Number(actionModal.outstanding) - Number(actionAmount),
                  ),
                )}{" "}
                por cobrar.
              </p>
            )}
            <div className="mt-7 flex justify-end gap-3 border-t border-slate-100 pt-5">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="rounded-xl px-4 py-2.5 font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                disabled={saving}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 font-bold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-700 disabled:opacity-60"
              >
                {saving
                  ? "Guardando..."
                  : actionModal.type === "loanPayment"
                    ? "Registrar abono"
                    : "Posponer"}
              </button>
            </div>
          </form>
        </div>
      )}
      <ConfirmationModal
        loading={saving}
        type="success"
        isOpen={Boolean(paymentConfirm)}
        onClose={() => setPaymentConfirm(null)}
        onConfirm={async () => {
          if (paymentConfirm) {
            await confirmObligation(paymentConfirm.id);
            setPaymentConfirm(null);
          }
        }}
        title="Confirmar pago realizado"
        message={`${paymentConfirm?.description || ""}: se descontarán ${money.format(Number(paymentConfirm?.amount || 0))} del dinero personal y se registrará el pago. Confirma únicamente si ya lo realizaste.`}
        confirmText="Sí, ya pagué"
      />
      <ConfirmationModal
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={runConfirmedAction}
        type="danger"
        title={
          confirmAction?.type === "remove"
            ? "Eliminar gestión personal"
            : confirmAction?.type === "deactivateRecurrence"
              ? "Desactivar planificación"
              : "Desvincular grupo"
        }
        message={
          confirmAction?.type === "remove"
            ? "El historial se conservará y podrás habilitar nuevamente la gestión."
            : confirmAction?.type === "deactivateRecurrence"
              ? "La regla dejará de aparecer en la planificación. No se modificarán movimientos ni saldos."
              : "El capital del grupo dejará de formar parte de los valores personales."
        }
        confirmText={
          confirmAction?.type === "remove"
            ? "Eliminar gestión"
            : confirmAction?.type === "deactivateRecurrence"
              ? "Desactivar"
              : "Desvincular"
        }
      />
    </div>
  );
}

function Card({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  tone: "emerald" | "blue" | "violet" | "rose";
}) {
  const styles = {
    emerald: "bg-emerald-50 text-emerald-700",
    blue: "bg-sky-50 text-sky-700",
    violet: "bg-violet-50 text-violet-700",
    rose: "bg-rose-50 text-rose-700",
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5">
      <div className="flex justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <div className={`p-2 rounded-xl ${styles[tone]}`}>{icon}</div>
      </div>
      <p className="mt-4 text-2xl font-bold text-slate-800">{value}</p>
    </div>
  );
}

const panel =
  "overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm";
const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50";
const quietButton =
  "inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100";
const frequencyLabel = (frequency: string) =>
  ({
    weekly: "Cada semana",
    monthly: "Cada mes",
    yearly: "Cada año",
    one_time: "Una vez",
  })[frequency] || frequency;
function SectionTitle({
  title,
  subtitle,
  extra,
}: {
  title: string;
  subtitle?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 p-5">
      <div>
        <h2 className="font-bold text-slate-800">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {extra}
    </div>
  );
}
function Empty({ text }: { text: string }) {
  return (
    <div className="px-5 py-10 text-center">
      <CalendarDays className="mx-auto mb-3 h-7 w-7 text-slate-300" />
      <p className="text-sm text-slate-500">{text}</p>
    </div>
  );
}
