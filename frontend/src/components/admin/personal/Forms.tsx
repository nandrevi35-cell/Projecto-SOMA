"use client";

import { FormEvent, ReactNode, useState } from "react";
import { toast } from "sonner";
import { ecuadorToday, fmt, FREQUENCY_LABEL } from "./format";
import { api } from "./usePersonal";
import { btnGhost, btnPrimary, Field, inputClass, Modal, Segmented } from "./ui";
import type { Dashboard, MovementKind, PersonalLoan } from "./types";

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
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const categories = data.categories.filter((c) => c.kind === kind && c.name !== "Intereses");

  return (
    <Modal title="Registrar movimiento" subtitle="Un ingreso o un gasto que ya ocurrió." onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => { e.preventDefault(); void run(() => api(`/api/admin/personal/${userId}/transactions`, "POST", { kind, description, amount: Number(amount), occurredOn, categoryId: categoryId || undefined, notes: notes || undefined }), "Movimiento registrado."); }}>
        <Segmented label="Tipo de movimiento" value={kind} onChange={(next) => { setKind(next); setCategoryId(""); }} options={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }]} />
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

// ------------------------------------------------------------------------- pago
export function ObligationForm({ userId, data, onClose, onSaved }: FormProps & { data: Dashboard }) {
  const today = ecuadorToday();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState<"one_time" | "weekly" | "monthly" | "yearly">("monthly");
  const [dueOn, setDueOn] = useState(today);
  const [dayOfMonth, setDayOfMonth] = useState(String(Number(today.slice(8))));
  const [dayOfWeek, setDayOfWeek] = useState("1");
  const [categoryId, setCategoryId] = useState("");
  const { saving, error, run } = useSubmit(onSaved, onClose);
  const categories = data.categories.filter((c) => c.kind === "expense");

  return (
    <Modal title="Nuevo pago" subtitle="Un pago que debes hacer: único o recurrente." onClose={onClose} busy={saving}>
      <Form onSubmit={(e) => {
        e.preventDefault();
        void run(() => api(`/api/admin/personal/${userId}/obligations`, "POST", {
          kind: "expense", frequency, description, amount: Number(amount), dueOn,
          dayOfMonth: ["monthly", "yearly"].includes(frequency) ? Number(dayOfMonth) : undefined,
          dayOfWeek: frequency === "weekly" ? Number(dayOfWeek) : undefined,
          categoryId: categoryId || undefined,
        }), "Pago agregado.");
      }}>
        <Field label="Concepto"><input required value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} placeholder="Ej.: Plan de celular" maxLength={255} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto (USD)"><input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} placeholder="0,00" /></Field>
          <Field label="Primer vencimiento"><input required type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} className={inputClass} /></Field>
        </div>
        <Field label="Frecuencia">
          <select value={frequency} onChange={(e) => setFrequency(e.target.value as typeof frequency)} className={inputClass}>
            {Object.entries(FREQUENCY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        {["monthly", "yearly"].includes(frequency) && (
          <Field label="Día del mes"><input type="number" min="1" max="31" value={dayOfMonth} onChange={(e) => setDayOfMonth(e.target.value)} className={inputClass} /></Field>
        )}
        {frequency === "weekly" && (
          <Field label="Día de la semana">
            <select value={dayOfWeek} onChange={(e) => setDayOfWeek(e.target.value)} className={inputClass}>
              {["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"].map((name, i) => <option key={name} value={i}>{name}</option>)}
            </select>
          </Field>
        )}
        {categories.length > 0 && (
          <Field label="Categoría (opcional)">
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
              <option value="">Sin categoría</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        <Footer saving={saving} error={error} label="Guardar pago" onClose={onClose} />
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
      <Form onSubmit={(e) => { e.preventDefault(); void run(() => api(`/api/admin/personal/${userId}/loans`, "POST", { borrowerName, amount: Number(amount), lentOn, reminderOn: reminderOn || undefined, description: description || undefined }), "Préstamo registrado."); }}>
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
        void run(() => api(`/api/admin/personal/${userId}/loans/${loan.id}/payments`, "POST", { amount: payment, paidOn, notes: notes.trim() || undefined, requestId }), "Abono registrado.");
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
