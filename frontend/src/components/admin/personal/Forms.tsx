"use client";

import { FormEvent, ReactNode, useState } from "react";
import { toast } from "sonner";
import { ecuadorToday, fmt, FREQUENCY_LABEL } from "./format";
import { api, personalApi } from "./usePersonal";
import { btnGhost, btnPrimary, Field, inputClass, Modal, Segmented } from "./ui";
import type { CashAccount, Dashboard, Goal, MovementKind, PersonalLoan, Plan } from "./types";

interface FormProps {
  userId: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

/** Envío común: bloquea el botón, muestra el error del backend dentro del formulario. */
function useSubmit(onSaved: () => Promise<void> | void, onClose: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>, success?: string) => {
    setError("");
    setSaving(true);
    try {
      await work();
      if (success) toast.success(success);
      onClose();
      await onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, run };
}

function Footer({ saving, error, label, onClose }: { saving: boolean; error: string; label: string; onClose: () => void }) {
  return (
    <>
      {error && <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} disabled={saving} className={btnGhost}>Cancelar</button>
        <button type="submit" disabled={saving} className={btnPrimary}>{saving ? "Guardando…" : label}</button>
      </div>
    </>
  );
}

const Form = ({ onSubmit, children }: { onSubmit: (event: FormEvent) => void; children: ReactNode }) => (
  <form onSubmit={onSubmit} className="space-y-4">{children}</form>
);

// ------------------------------------------------------------------------ movimiento
export function MovementForm({ userId, data, onClose, onSaved }: FormProps & { data: Dashboard }) {
  const [kind, setKind] = useState<MovementKind>("expense");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(ecuadorToday());
  const [categoryId, setCategoryId] = useState("");
  const [notes, setNotes] = useState("");
  const [account, setAccount] = useState<CashAccount>("bank");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const categories = data.categories.filter((c) => c.kind === kind && c.name !== "Intereses");
  const cashEnabled = Boolean(data.summary.cash_enabled);

  return (
    <Modal title="Registrar movimiento" subtitle="Un ingreso o un gasto que ya ocurrió." onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => { e.preventDefault(); void run(() => api(`${personalApi(userId)}/transactions`, "POST", { kind, description, amount: Number(amount), occurredOn, categoryId: categoryId || undefined, notes: notes || undefined, ...(cashEnabled && account === "cash" ? { account } : {}) }), "Movimiento registrado."); }}>
        <Segmented label="Tipo de movimiento" value={kind} onChange={(next) => { setKind(next); setCategoryId(""); }} options={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }]} />
        {cashEnabled && (
          <Segmented label={kind === "expense" ? "¿Con qué pagaste?" : "¿Dónde entró?"} value={account} onChange={setAccount} options={[{ value: "bank", label: "Cuenta del banco" }, { value: "cash", label: "Efectivo" }]} />
        )}
        <Field label="Descripción">
          <input list="personal-descriptions" required value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} placeholder="Ej.: Supermercado" maxLength={255} />
          <datalist id="personal-descriptions">{data.descriptions.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto (USD)"><input required inputMode="decimal" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} placeholder="0,00" /></Field>
          <Field label="Fecha"><input required type="date" max={ecuadorToday()} value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} className={inputClass} /></Field>
        </div>
        {categories.length > 0 && (
          <Field label="Categoría (opcional)">
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
              <option value="">Sin categoría</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Nota (opcional)"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} className={inputClass} /></Field>
        <Footer saving={saving} error={error} label="Guardar movimiento" onClose={onClose} />
      </Form>
    </Modal>
  );
}

// ------------------------------------------------------------------------ préstamo
export function LoanForm({ userId, onClose, onSaved }: FormProps) {
  const [borrowerName, setBorrowerName] = useState("");
  const [amount, setAmount] = useState("");
  const [lentOn, setLentOn] = useState(ecuadorToday());
  const [reminderOn, setReminderOn] = useState("");
  const [description, setDescription] = useState("");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  return (
    <Modal title="Registrar préstamo" subtitle="Dinero que prestaste y debes cobrar." onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => { e.preventDefault(); void run(() => api(`${personalApi(userId)}/loans`, "POST", { borrowerName, amount: Number(amount), lentOn, reminderOn: reminderOn || undefined, description: description || undefined }), "Préstamo registrado."); }}>
        <Field label="¿A quién le prestaste?"><input required value={borrowerName} onChange={(e) => setBorrowerName(e.target.value)} className={inputClass} maxLength={120} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto (USD)"><input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} placeholder="0,00" /></Field>
          <Field label="Fecha de entrega"><input required type="date" max={ecuadorToday()} value={lentOn} onChange={(e) => setLentOn(e.target.value)} className={inputClass} /></Field>
        </div>
        <Field label="Concepto (opcional)"><input value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} maxLength={255} /></Field>
        <Field label="Recordar el cobro desde (opcional)"><input type="date" value={reminderOn} onChange={(e) => setReminderOn(e.target.value)} className={inputClass} /></Field>
        <Footer saving={saving} error={error} label="Guardar préstamo" onClose={onClose} />
      </Form>
    </Modal>
  );
}

// -------------------------------------------------------------------------- abono
export function LoanPaymentForm({ userId, loan, onClose, onSaved }: FormProps & { loan: PersonalLoan }) {
  const outstanding = Number(loan.outstanding_amount);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(ecuadorToday());
  const [notes, setNotes] = useState("");
  // Clave de idempotencia: un doble clic o un reintento no registra el abono dos veces.
  const [requestId] = useState(() => crypto.randomUUID());
  const [localError, setLocalError] = useState("");
  const { saving, error, run } = useSubmit(onSaved, onClose);

  return (
    <Modal title="Registrar abono" subtitle={`${loan.borrower_name} · por recuperar ${fmt(outstanding)}`} onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => {
        e.preventDefault();
        const payment = Math.round(Number(amount) * 100) / 100;
        if (!Number.isFinite(payment) || payment <= 0 || payment > outstanding) { setLocalError("Ingresa un abono válido dentro del saldo pendiente."); return; }
        setLocalError("");
        void run(() => api(`${personalApi(userId)}/loans/${loan.id}/payments`, "POST", { amount: payment, paidOn, notes: notes.trim() || undefined, requestId }), "Abono registrado.");
      }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto del abono"><input required type="number" min="0.01" step="0.01" max={outstanding} value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} placeholder="0,00" /></Field>
          <Field label="Fecha"><input required type="date" max={ecuadorToday()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} /></Field>
        </div>
        <Field label="Nota (opcional)"><input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} maxLength={500} /></Field>
        <Footer saving={saving} error={localError || error} label="Registrar abono" onClose={onClose} />
      </Form>
    </Modal>
  );
}

// ------------------------------------------------------------------------ posponer
export function PostponeForm({ title, subtitle, url, onClose, onSaved }: Omit<FormProps, "userId"> & { title: string; subtitle: string; url: string }) {
  const [days, setDays] = useState("3");
  const [localError, setLocalError] = useState("");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => {
        e.preventDefault();
        const n = Number(days);
        if (!Number.isInteger(n) || n < 1 || n > 365) { setLocalError("Ingresa una cantidad válida de días."); return; }
        setLocalError("");
        void run(() => api(url, "POST", { days: n }), "Recordatorio pospuesto.");
      }}>
        <Field label="Posponer por (días)"><input required type="number" min="1" max="365" value={days} onChange={(e) => setDays(e.target.value)} className={inputClass} /></Field>
        <Footer saving={saving} error={localError || error} label="Posponer" onClose={onClose} />
      </Form>
    </Modal>
  );
}

// ------------------------------------------------------------------------ planificación
type Repeat = "one_time" | "weekly" | "monthly" | "yearly";

/**
 * Crea o edita lo planificado. Un gasto que se REPITE (arriendo, plan de celular, cuotas) se guarda
 * como pago por realizar recurrente (`/obligations`): la proyección lo cuenta en cada vencimiento y se
 * confirma uno a la vez. Lo que ocurre una sola vez, gasto o ingreso, es una planificación (`/plans`).
 * Nada de esto mueve el saldo real hasta que se marca como cumplido.
 */
export function PlanForm({ userId, data, plan, initialKind = "expense", onClose, onSaved }: FormProps & { data: Dashboard; plan?: Plan; initialKind?: MovementKind }) {
  const [kind, setKind] = useState<MovementKind>(plan?.kind ?? initialKind);
  const [repeat, setRepeat] = useState<Repeat>("one_time");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [amount, setAmount] = useState(plan ? String(Number(plan.amount)) : "");
  const [plannedOn, setPlannedOn] = useState(plan?.planned_on.slice(0, 10) ?? ecuadorToday());
  const [categoryId, setCategoryId] = useState(plan?.category_id ?? "");
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const categories = data.categories.filter((c) => c.kind === kind && c.name !== "Intereses");
  const income = kind === "income";
  // Solo los gastos nuevos pueden repetirse (los pagos por realizar son gastos).
  const recurring = !plan && !income && repeat !== "one_time";
  const date = new Date(`${plannedOn}T12:00:00`);
  const weekday = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][date.getDay()];

  const submit = () => {
    if (recurring) {
      return api(`${personalApi(userId)}/obligations`, "POST", {
        kind: "expense", frequency: repeat, description, amount: Number(amount), dueOn: plannedOn,
        dayOfMonth: repeat === "weekly" ? undefined : date.getDate(),
        dayOfWeek: repeat === "weekly" ? date.getDay() : undefined,
        categoryId: categoryId || undefined,
      });
    }
    const body = { kind, description, amount: Number(amount), plannedOn, categoryId: categoryId || undefined, notes: notes.trim() || undefined };
    return plan ? api(`${personalApi(userId)}/plans/${plan.id}`, "PUT", body) : api(`${personalApi(userId)}/plans`, "POST", body);
  };

  return (
    <Modal
      title={plan ? "Editar planificación" : income ? "Planificar ingreso" : "Planificar gasto"}
      subtitle={income ? "Dinero que esperas recibir. Se suma solo en la planificación." : "Dinero que vas a pagar. Se aparta solo en la planificación."}
      onClose={onClose}
      busy={saving}
    >
      <Form onSubmit={(e) => { e.preventDefault(); void run(submit, plan ? "Planificación actualizada." : "Agregado a la planificación."); }}>
        <Segmented label="Tipo" value={kind} onChange={(next) => { setKind(next); setCategoryId(""); }} options={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }]} />
        <Field label="Concepto">
          <input list="personal-plan-descriptions" required value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} placeholder={income ? "Ej.: Sueldo de noviembre" : "Ej.: Matrícula de la universidad"} maxLength={255} />
          <datalist id="personal-plan-descriptions">{data.descriptions.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto (USD)"><input required inputMode="decimal" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} placeholder="0,00" /></Field>
          <Field label={income ? "¿Cuándo llega?" : recurring ? "Primer pago" : "¿Cuándo pagas?"}><input required type="date" value={plannedOn} onChange={(e) => setPlannedOn(e.target.value)} className={inputClass} /></Field>
        </div>
        {!plan && !income && (
          <Field
            label="Repetir"
            hint={recurring
              ? repeat === "weekly" ? `Cada ${weekday}. Se confirma un pago a la vez.` : repeat === "monthly" ? `El día ${date.getDate()} de cada mes. Se confirma un pago a la vez.` : `Cada ${date.getDate()} de ${date.toLocaleDateString("es-EC", { month: "long" })}. Se confirma un pago a la vez.`
              : undefined}
          >
            <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)} className={inputClass}>
              {Object.entries(FREQUENCY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
        )}
        {categories.length > 0 && (
          <Field label="Categoría (opcional)" hint="Se usará en el movimiento real cuando lo marques como cumplido.">
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
              <option value="">Sin categoría</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        {!recurring && <Field label="Nota (opcional)"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} className={inputClass} /></Field>}
        {!income && <p className="text-sm text-slate-500">Te avisamos por WhatsApp a las 9 de la mañana, el día 1 de ese mes y el mismo día del pago.</p>}
        <Footer saving={saving} error={error} label={plan ? "Guardar cambios" : "Agregar a la planificación"} onClose={onClose} />
      </Form>
    </Modal>
  );
}

/** Marca una planificación como cumplida: aquí SÍ se registra el movimiento real. */
export function CompletePlanForm({ userId, plan, onClose, onSaved }: FormProps & { plan: Plan }) {
  const today = ecuadorToday();
  const planned = plan.planned_on.slice(0, 10);
  const [amount, setAmount] = useState(String(Number(plan.amount)));
  const [occurredOn, setOccurredOn] = useState(planned < today ? planned : today);
  const [notes, setNotes] = useState("");
  const [localError, setLocalError] = useState("");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const income = plan.kind === "income";
  const value = Number(amount);
  const valid = Number.isFinite(value) && value > 0;

  return (
    <Modal title={income ? "Confirmar ingreso recibido" : "Confirmar gasto realizado"} subtitle={`${plan.description} · planificado ${fmt(plan.amount)}`} onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => {
        e.preventDefault();
        if (!valid) { setLocalError("Ingresa un monto válido."); return; }
        setLocalError("");
        void run(() => api(`${personalApi(userId)}/plans/${plan.id}/complete`, "POST", { amount: Math.round(value * 100) / 100, occurredOn, notes: notes.trim() || undefined }), income ? "Ingreso registrado." : "Gasto registrado.");
      }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto real (USD)"><input required inputMode="decimal" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} /></Field>
          <Field label="Fecha real"><input required type="date" max={today} value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} className={inputClass} /></Field>
        </div>
        <Field label="Nota (opcional)"><input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} maxLength={500} /></Field>
        <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600">
          Se registrará un {income ? "ingreso" : "gasto"} real de <strong className="tabular-nums text-slate-900">{valid ? fmt(value) : "—"}</strong> en tus movimientos y desde ahora {income ? "se suma a" : "se resta de"} tu saldo. Confírmalo solo si ya ocurrió.
        </p>
        <Footer saving={saving} error={localError || error} label={income ? "Sí, ya lo recibí" : "Sí, ya lo pagué"} onClose={onClose} />
      </Form>
    </Modal>
  );
}

// ---------------------------------------------------------------------- metas de ahorro
const GOAL_IDEAS = ["Navidad", "Útiles escolares", "Emergencias", "Viaje", "Arreglo de la casa"];

export function GoalForm({ userId, goal, onClose, onSaved }: FormProps & { goal?: Goal }) {
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? String(Number(goal.target_amount)) : "");
  const [targetOn, setTargetOn] = useState(goal?.target_on ?? "");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const submit = () => {
    const body = { name: name.trim(), targetAmount: Number(target), targetOn: targetOn || undefined };
    return goal ? api(`${personalApi(userId)}/goals/${goal.id}`, "PUT", body) : api(`${personalApi(userId)}/goals`, "POST", body);
  };
  return (
    <Modal title={goal ? "Editar meta" : "Nueva meta de ahorro"} subtitle="Lo que apartes sigue en tu cuenta y ganando interés; solo queda reservado para esto." onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => { e.preventDefault(); void run(submit, goal ? "Meta actualizada." : "Meta creada."); }}>
        <Field label="¿Para qué estás ahorrando?">
          <input required value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} text-base sm:text-sm`} placeholder="Ej.: Útiles escolares" maxLength={80} />
        </Field>
        {!goal && !name && (
          <div className="-mt-2 flex flex-wrap gap-1.5">
            {GOAL_IDEAS.map((idea) => (
              <button key={idea} type="button" onClick={() => setName(idea)} className="min-h-9 rounded-full bg-[#F6F5F0] px-3 text-xs font-semibold text-[#1E4D2B] ring-1 ring-[#1E4D2B]/10 hover:bg-[#EEF4EF]">{idea}</button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="¿Cuánto necesitas?"><input required inputMode="decimal" type="number" min="0.01" step="0.01" value={target} onChange={(e) => setTarget(e.target.value)} className={`${inputClass} text-base sm:text-sm`} placeholder="0,00" /></Field>
          <Field label="¿Para cuándo? (opcional)"><input type="date" min={ecuadorToday()} value={targetOn} onChange={(e) => setTargetOn(e.target.value)} className={`${inputClass} text-base sm:text-sm`} /></Field>
        </div>
        <Footer saving={saving} error={error} label={goal ? "Guardar" : "Crear meta"} onClose={onClose} />
      </Form>
    </Modal>
  );
}

export function GoalMoveForm({ userId, goal, kind, free, onClose, onSaved }: FormProps & { goal: Goal; kind: "deposit" | "withdrawal"; free: number }) {
  const deposit = kind === "deposit";
  const suggested = deposit ? Math.min(goal.plan.perMonth ?? goal.plan.remaining, Math.max(free, 0)) : goal.plan.saved;
  const [amount, setAmount] = useState(suggested > 0 ? String(suggested) : "");
  const [note, setNote] = useState("");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const submit = () => api(`${personalApi(userId)}/goals/${goal.id}/movements`, "POST", { kind, amount: Number(amount), note: note.trim() || undefined });
  return (
    <Modal
      title={deposit ? `Apartar para ${goal.name}` : goal.plan.achieved ? `Usar el dinero de ${goal.name}` : `Sacar de ${goal.name}`}
      subtitle={deposit
        ? `Tienes ${fmt(Math.max(free, 0))} libres. El dinero no sale de tu cuenta: queda reservado.`
        : `Tiene ${fmt(goal.plan.saved)} apartados. Lo que saques vuelve a quedar libre; cuando lo gastes, regístralo como un gasto.`}
      onClose={onClose}
      busy={saving}
    >
      <Form onSubmit={(e) => { e.preventDefault(); void run(submit, deposit ? "Dinero apartado." : "Dinero liberado."); }}>
        <Field label="Monto (USD)" hint={deposit && goal.plan.perMonth ? `Para llegar a tiempo, aparta ${fmt(goal.plan.perMonth)} al mes.` : undefined}>
          <input required autoFocus inputMode="decimal" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputClass} text-base sm:text-sm`} placeholder="0,00" />
        </Field>
        <Field label="Nota (opcional)"><input value={note} onChange={(e) => setNote(e.target.value)} className={`${inputClass} text-base sm:text-sm`} maxLength={255} placeholder={deposit ? "Ej.: De la quincena" : "Ej.: Compré los útiles"} /></Field>
        <Footer saving={saving} error={error} label={deposit ? "Apartar" : "Sacar"} onClose={onClose} />
      </Form>
    </Modal>
  );
}

// ------------------------------------------------------------------------- efectivo
/**
 * Activar el efectivo (docs/efectivo.md): cuánto efectivo tiene hoy. Si ya lo usa, corregir ese
 * monto inicial o quitarlo (solo cuando ya no le queda efectivo).
 */
export function CashSetupForm({ userId, data, onClose, onSaved }: FormProps & { data: Dashboard }) {
  const enabled = Boolean(data.summary.cash_enabled);
  const opening = (data.profile as { cash_opening_balance?: string | number } | undefined)?.cash_opening_balance;
  const [amount, setAmount] = useState(enabled && opening != null ? String(Number(opening)) : "");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const url = `${personalApi(userId)}/cash`;
  return (
    <Modal
      title={enabled ? "Tu efectivo" : "¿Tienes dinero en efectivo?"}
      subtitle={enabled ? "Corrige con cuánto efectivo empezaste o deja de usarlo." : "Anota también lo que tienes en la billetera o en casa. Tu cuenta del banco no cambia."}
      onClose={onClose}
      busy={saving}
    >
      <Form onSubmit={(e) => { e.preventDefault(); void run(() => api(url, "PUT", { enabled: true, openingAmount: Number(amount || 0) }), enabled ? "Efectivo actualizado." : "Listo: ya puedes anotar tu efectivo."); }}>
        <Field label={enabled ? "Efectivo con el que empezaste (USD)" : "¿Cuánto efectivo tienes hoy? (USD)"}>
          <input required inputMode="decimal" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} placeholder="0,00" autoFocus />
        </Field>
        <p className="text-sm text-slate-500">Desde hoy, al registrar un gasto o un ingreso eliges si fue con tu cuenta del banco o en efectivo. El interés del banco no cuenta el efectivo.</p>
        <Footer saving={saving} error={error} label={enabled ? "Guardar" : "Empezar a usar efectivo"} onClose={onClose} />
        {enabled && (
          <button type="button" disabled={saving} onClick={() => void run(() => api(url, "PUT", { enabled: false }), "Dejaste de usar efectivo.")} className="w-full rounded-xl px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50">
            Dejar de usar efectivo
          </button>
        )}
      </Form>
    </Modal>
  );
}

/** Retirar del banco o depositar efectivo: el dinero propio no cambia, solo de dónde está. */
export function CashTransferForm({ userId, data, onClose, onSaved }: FormProps & { data: Dashboard }) {
  const [direction, setDirection] = useState<"withdraw" | "deposit">("withdraw");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(ecuadorToday());
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const cash = data.summary.cash_balance ?? 0;
  const bank = data.summary.bank_balance ?? data.summary.personal_balance;
  return (
    <Modal title="Retirar o depositar" subtitle="Mueve dinero entre tu cuenta del banco y tu efectivo." onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => { e.preventDefault(); void run(() => api(`${personalApi(userId)}/cash/transfers`, "POST", { direction, amount: Number(amount), occurredOn }), direction === "withdraw" ? "Retiro anotado." : "Depósito anotado."); }}>
        <Segmented label="Qué hiciste" value={direction} onChange={setDirection} options={[{ value: "withdraw", label: "Retiré del banco" }, { value: "deposit", label: "Deposité efectivo" }]} />
        <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600">
          {direction === "withdraw" ? <>Sale de tu cuenta del banco ({fmt(bank)}) y entra a tu efectivo.</> : <>Sale de tu efectivo ({fmt(cash)}) y entra a tu cuenta del banco.</>}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto (USD)"><input required inputMode="decimal" type="number" min="0.01" step="0.01" max={direction === "deposit" ? cash : undefined} value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} placeholder="0,00" /></Field>
          <Field label="Fecha"><input required type="date" max={ecuadorToday()} value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} className={inputClass} /></Field>
        </div>
        <Footer saving={saving} error={error} label={direction === "withdraw" ? "Anotar retiro" : "Anotar depósito"} onClose={onClose} />
      </Form>
    </Modal>
  );
}
