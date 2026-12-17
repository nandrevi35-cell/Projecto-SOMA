import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { longDay, money } from "../format";
import { dayParts, parseAmount, requestId } from "./input";
import { Chips, DateField, Field, FormError, GhostButton, MoneyBox, Note, PrimaryButton, Segmented, Sheet, TextBox } from "./kit";
import type { Goal, Kind, MyFinance, Obligation, PersonalLoan, Plan } from "./types";

// Formularios de «Mis finanzas»: los mismos de la web del socio (frontend/.../personal/Forms.tsx),
// con los mismos cuerpos hacia /personal-management/me. El servidor valida y calcula todo.

export type Send = (path: string, body: object, method?: "POST" | "PUT") => Promise<unknown>;

export type Dialog =
  | { type: "movement"; kind: Kind }
  | { type: "cashSetup" }
  | { type: "cashTransfer" }
  | { type: "plan"; kind: Kind; plan?: Plan }
  | { type: "completePlan"; plan: Plan }
  | { type: "cancelPlan"; plan: Plan }
  | { type: "confirmObligation"; obligation: Obligation }
  | { type: "postponeObligation"; obligation: Obligation }
  | { type: "deleteObligation"; obligation: Obligation }
  | { type: "goal"; goal?: Goal }
  | { type: "goalMove"; goal: Goal; kind: "deposit" | "withdrawal" }
  | { type: "archiveGoal"; goal: Goal }
  | { type: "loan" }
  | { type: "loanPayment"; loan: PersonalLoan }
  | { type: "postponeLoan"; loan: PersonalLoan }
  | { type: "groups" }
  | { type: "unlinkGroup"; group: { id: string; name: string } };

type Props = { dialog: Dialog; data: MyFinance; today: string; send: Send; get: (path: string) => Promise<unknown>; onClose: () => void; onDone: (message: string) => void; onSwitch?: (dialog: Dialog) => void };

function useSubmit(onDone: (message: string) => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>, success: string) => {
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      await work();
      onDone(success);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "No se pudo guardar. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, setError, run };
}

const dateOnly = (value: string) => value.slice(0, 10);

function suggestions(all: string[], typed: string) {
  const query = typed.trim().toLocaleLowerCase("es-EC");
  return all
    .filter((d) => d.toLocaleLowerCase("es-EC") !== query && (!query || d.toLocaleLowerCase("es-EC").includes(query)))
    .slice(0, 5)
    .map((d) => ({ key: d, label: d }));
}

function CategoryChips({ data, kind, value, onChange }: { data: MyFinance; kind: Kind; value: string; onChange: (id: string) => void }) {
  const items = data.categories.filter((c) => c.kind === kind && c.name !== "Intereses").map((c) => ({ key: c.id, label: c.name }));
  if (!items.length) return null;
  return (
    <Field label="Categoría (opcional)">
      <Chips items={items} selected={value} onPick={(id) => onChange(id === value ? "" : id)} />
    </Field>
  );
}

export function FinanceDialog(props: Props) {
  const { dialog } = props;
  switch (dialog.type) {
    case "movement":
      return <MovementForm {...props} initialKind={dialog.kind} />;
    case "cashSetup":
      return <CashSetupForm {...props} />;
    case "cashTransfer":
      return <CashTransferForm {...props} />;
    case "plan":
      return <PlanForm {...props} initialKind={dialog.kind} plan={dialog.plan} />;
    case "completePlan":
      return <CompletePlanForm {...props} plan={dialog.plan} />;
    case "goal":
      return <GoalForm {...props} goal={dialog.goal} />;
    case "goalMove":
      return <GoalMoveForm {...props} goal={dialog.goal} kind={dialog.kind} />;
    case "loan":
      return <LoanForm {...props} />;
    case "loanPayment":
      return <LoanPaymentForm {...props} loan={dialog.loan} />;
    case "postponeObligation":
      return <PostponeForm {...props} title="Recordar más tarde" subtitle={`${dialog.obligation.description} · ${money(Number(dialog.obligation.amount))}`} path={`obligations/${dialog.obligation.id}/postpone`} />;
    case "postponeLoan":
      return <PostponeForm {...props} title="Cobrar más tarde" subtitle={`${dialog.loan.borrower_name} · te debe ${money(Number(dialog.loan.outstanding_amount))}`} path={`loans/${dialog.loan.id}/postpone`} />;
    case "groups":
      return <GroupsForm {...props} />;
    default:
      return <ConfirmForm {...props} />;
  }
}

// ------------------------------------------------------------------ movimiento
function MovementForm({ data, today, send, onClose, onDone, initialKind }: Props & { initialKind: Kind }) {
  const [kind, setKind] = useState<Kind>(initialKind);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(today);
  const [categoryId, setCategoryId] = useState("");
  const [notes, setNotes] = useState("");
  const [account, setAccount] = useState<"bank" | "cash">("bank");
  const { saving, error, setError, run } = useSubmit(onDone);
  const income = kind === "income";
  const withCash = !!data.cash_view;
  const submit = () => {
    const value = parseAmount(amount);
    if (!description.trim()) return setError("Escribe en qué fue.");
    if (value === null) return setError("Escribe un monto válido, por ejemplo 12.50.");
    const body = { kind, description: description.trim(), amount: value, occurredOn, categoryId: categoryId || undefined, notes: notes.trim() || undefined, ...(withCash && account === "cash" ? { account } : {}) };
    void run(() => send("transactions", body), income ? "Ingreso registrado." : "Gasto registrado.");
  };
  return (
    <Sheet visible title={income ? "Registrar ingreso" : "Registrar gasto"} subtitle="Algo que ya pasó: cambia tu saldo desde hoy." busy={saving} onClose={onClose}>
      <Segmented value={kind} onChange={(next) => { setKind(next); setCategoryId(""); }} options={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }]} />
      <Field label="¿Cuánto?">
        <MoneyBox value={amount} onChange={setAmount} />
      </Field>
      {withCash ? (
        <Field label={income ? "¿Dónde entró?" : "¿Con qué pagaste?"}>
          <Segmented value={account} onChange={setAccount} options={[{ value: "bank", label: "Cuenta del banco" }, { value: "cash", label: "Efectivo" }]} />
        </Field>
      ) : null}
      <Field label={income ? "¿De dónde vino?" : "¿En qué fue?"}>
        <TextBox value={description} onChangeText={setDescription} placeholder={income ? "Ej.: Sueldo" : "Ej.: Supermercado"} maxLength={255} accessibilityLabel="Descripción" />
        <Chips items={suggestions(data.descriptions, description)} onPick={setDescription} />
      </Field>
      <Field label="Fecha">
        <DateField value={occurredOn} onChange={setOccurredOn} today={today} max={today} />
      </Field>
      <CategoryChips data={data} kind={kind} value={categoryId} onChange={setCategoryId} />
      <Field label="Nota (opcional)">
        <TextBox value={notes} onChangeText={setNotes} multiline maxLength={2000} accessibilityLabel="Nota" />
      </Field>
      <FormError text={error} />
      <PrimaryButton label={income ? "Guardar ingreso" : "Guardar gasto"} busy={saving} onPress={submit} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ efectivo
// Efectivo (docs/efectivo.md): los mismos formularios que la web (Forms.tsx), mismos cuerpos.
function CashSetupForm({ data, send, onClose, onDone }: Props) {
  const cash = data.cash_view;
  const [amount, setAmount] = useState(cash ? String(cash.opening) : "");
  const { saving, error, setError, run } = useSubmit(onDone);
  const submit = () => {
    // El efectivo inicial puede ser 0 (aún no tiene, pero quiere anotarlo desde hoy).
    const value = /^\s*0+([.,]0{1,2})?\s*$/.test(amount) || amount.trim() === "" ? 0 : parseAmount(amount);
    if (value === null) return setError("Escribe un monto válido, por ejemplo 40.");
    void run(() => send("cash", { enabled: true, openingAmount: value }, "PUT"), cash ? "Efectivo actualizado." : "Listo: ya puedes anotar tu efectivo.");
  };
  return (
    <Sheet
      visible
      title={cash ? "Tu efectivo" : "¿Tienes dinero en efectivo?"}
      subtitle={cash ? "Corrige con cuánto efectivo empezaste o deja de usarlo." : "Anota también lo que tienes en la billetera o en casa. Tu cuenta del banco no cambia."}
      busy={saving}
      onClose={onClose}
    >
      <Field label={cash ? "Efectivo con el que empezaste" : "¿Cuánto efectivo tienes hoy?"}>
        <MoneyBox value={amount} onChange={setAmount} autoFocus />
      </Field>
      <Note>Desde hoy, al anotar un gasto o un ingreso eliges si fue con tu cuenta del banco o en efectivo. El interés del banco no cuenta el efectivo.</Note>
      <FormError text={error} />
      <PrimaryButton label={cash ? "Guardar" : "Empezar a usar efectivo"} busy={saving} onPress={submit} />
      {cash ? <GhostButton label="Dejar de usar efectivo" onPress={() => void run(() => send("cash", { enabled: false }, "PUT"), "Dejaste de usar efectivo.")} /> : null}
    </Sheet>
  );
}

function CashTransferForm({ data, today, send, onClose, onDone, onSwitch }: Props) {
  const cash = data.cash_view;
  const [direction, setDirection] = useState<"withdraw" | "deposit">("withdraw");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(today);
  // Un id por intento: si la respuesta no llega y se reintenta, el servidor no lo duplica.
  const [id] = useState(requestId);
  const { saving, error, setError, run } = useSubmit(onDone);
  const withdraw = direction === "withdraw";
  const submit = () => {
    const value = parseAmount(amount);
    if (value === null) return setError("Escribe un monto válido, por ejemplo 20.");
    void run(() => send("cash/transfers", { direction, amount: value, occurredOn, requestId: id }), withdraw ? "Retiro anotado." : "Depósito anotado.");
  };
  return (
    <Sheet visible title="Retirar o depositar" subtitle="Mueve dinero entre tu cuenta del banco y tu efectivo. Tu dinero propio no cambia." busy={saving} onClose={onClose}>
      <Segmented value={direction} onChange={setDirection} options={[{ value: "withdraw", label: "Retiré del banco" }, { value: "deposit", label: "Deposité efectivo" }]} />
      <Note>{withdraw ? `Sale de tu cuenta del banco (${money(cash?.bank ?? 0)}) y entra a tu efectivo.` : `Sale de tu efectivo (${money(cash?.cash ?? 0)}) y entra a tu cuenta del banco.`}</Note>
      <Field label="¿Cuánto?">
        <MoneyBox value={amount} onChange={setAmount} autoFocus />
      </Field>
      <Field label="Fecha">
        <DateField value={occurredOn} onChange={setOccurredOn} today={today} max={today} />
      </Field>
      <FormError text={error} />
      <PrimaryButton label={withdraw ? "Anotar retiro" : "Anotar depósito"} busy={saving} onPress={submit} />
      {onSwitch ? <GhostButton label="Ajustar el efectivo inicial" onPress={() => onSwitch({ type: "cashSetup" })} /> : null}
    </Sheet>
  );
}

// ------------------------------------------------------------------ planificación
type Repeat = "one_time" | "weekly" | "monthly" | "yearly";
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** Lo que se repite (arriendo, celular, cuotas) es un pago por realizar; lo de una vez, una planificación. */
function PlanForm({ data, today, send, onClose, onDone, initialKind, plan }: Props & { initialKind: Kind; plan?: Plan }) {
  const [kind, setKind] = useState<Kind>(plan?.kind ?? initialKind);
  const [repeat, setRepeat] = useState<Repeat>("one_time");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [amount, setAmount] = useState(plan ? String(Number(plan.amount)) : "");
  const [plannedOn, setPlannedOn] = useState(plan ? dateOnly(plan.planned_on) : today);
  const [categoryId, setCategoryId] = useState(plan?.category_id ?? "");
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const { saving, error, setError, run } = useSubmit(onDone);
  const income = kind === "income";
  const recurring = !plan && !income && repeat !== "one_time";
  const { dayOfMonth, dayOfWeek } = dayParts(plannedOn);
  const repeatHint =
    repeat === "weekly" ? `Cada ${WEEKDAYS[dayOfWeek]}.` : repeat === "monthly" ? `El día ${dayOfMonth} de cada mes.` : repeat === "yearly" ? `Cada ${longDay(plannedOn).replace(/ de \d{4}$/, "")}.` : undefined;
  const submit = () => {
    const value = parseAmount(amount);
    if (!description.trim()) return setError("Escribe qué es.");
    if (value === null) return setError("Escribe un monto válido, por ejemplo 12.50.");
    if (recurring) {
      return void run(
        () => send("obligations", { kind: "expense", frequency: repeat, description: description.trim(), amount: value, dueOn: plannedOn, dayOfMonth: repeat === "weekly" ? undefined : dayOfMonth, dayOfWeek: repeat === "weekly" ? dayOfWeek : undefined, categoryId: categoryId || undefined }),
        "Pago agregado.",
      );
    }
    const body = { kind, description: description.trim(), amount: value, plannedOn, categoryId: categoryId || undefined, notes: notes.trim() || undefined };
    void run(() => (plan ? send(`plans/${plan.id}`, body, "PUT") : send("plans", body)), plan ? "Cambios guardados." : "Agregado a tus planes.");
  };
  return (
    <Sheet
      visible
      title={plan ? "Editar plan" : income ? "Planificar un ingreso" : "Planificar un gasto"}
      subtitle={income ? "Dinero que esperas recibir. Tu saldo no cambia hasta que lo marques como recibido." : "Dinero que vas a pagar. Tu saldo no cambia hasta que lo marques como pagado."}
      busy={saving}
      onClose={onClose}
    >
      {!plan ? <Segmented value={kind} onChange={(next) => { setKind(next); setCategoryId(""); }} options={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }]} /> : null}
      <Field label="¿Cuánto?">
        <MoneyBox value={amount} onChange={setAmount} />
      </Field>
      <Field label="¿Qué es?">
        <TextBox value={description} onChangeText={setDescription} placeholder={income ? "Ej.: Décimo tercero" : "Ej.: Matrícula del colegio"} maxLength={255} accessibilityLabel="Concepto" />
        <Chips items={suggestions(data.descriptions, description)} onPick={setDescription} />
      </Field>
      <Field label={income ? "¿Cuándo llega?" : recurring ? "Primer pago" : "¿Cuándo pagas?"}>
        <DateField value={plannedOn} onChange={setPlannedOn} today={today} />
      </Field>
      {!plan && !income ? (
        <Field label="¿Se repite?" hint={recurring ? `${repeatHint} Confirmas un pago a la vez.` : undefined}>
          <Chips
            items={[{ key: "one_time", label: "Una vez" }, { key: "weekly", label: "Cada semana" }, { key: "monthly", label: "Cada mes" }, { key: "yearly", label: "Cada año" }]}
            selected={repeat}
            onPick={(key) => setRepeat(key as Repeat)}
          />
        </Field>
      ) : null}
      <CategoryChips data={data} kind={kind} value={categoryId} onChange={setCategoryId} />
      {!recurring ? (
        <Field label="Nota (opcional)">
          <TextBox value={notes} onChangeText={setNotes} multiline maxLength={2000} accessibilityLabel="Nota" />
        </Field>
      ) : null}
      {!income ? <Note>Te avisamos por WhatsApp a las 9 de la mañana: el día 1 de ese mes y el mismo día del pago.</Note> : null}
      <FormError text={error} />
      <PrimaryButton label={plan ? "Guardar cambios" : "Agregar a mis planes"} busy={saving} onPress={submit} />
    </Sheet>
  );
}

/** Al cumplir un plan SÍ se registra el movimiento real. */
function CompletePlanForm({ today, send, onClose, onDone, plan }: Props & { plan: Plan }) {
  const planned = dateOnly(plan.planned_on);
  const [amount, setAmount] = useState(String(Number(plan.amount)));
  const [occurredOn, setOccurredOn] = useState(planned < today ? planned : today);
  const { saving, error, setError, run } = useSubmit(onDone);
  const income = plan.kind === "income";
  const submit = () => {
    const value = parseAmount(amount);
    if (value === null) return setError("Escribe un monto válido, por ejemplo 12.50.");
    void run(() => send(`plans/${plan.id}/complete`, { amount: value, occurredOn }), income ? "Ingreso registrado." : "Gasto registrado.");
  };
  return (
    <Sheet visible title={income ? "¿Ya lo recibiste?" : "¿Ya lo pagaste?"} subtitle={`${plan.description} · planificado ${money(Number(plan.amount))}`} busy={saving} onClose={onClose}>
      <Field label={income ? "¿Cuánto recibiste?" : "¿Cuánto pagaste?"}>
        <MoneyBox value={amount} onChange={setAmount} />
      </Field>
      <Field label="¿Qué día?">
        <DateField value={occurredOn} onChange={setOccurredOn} today={today} max={today} />
      </Field>
      <Note>{income ? "Se suma a tu saldo y queda en tus movimientos." : "Se resta de tu saldo y queda en tus movimientos."} Confírmalo solo si ya pasó.</Note>
      <FormError text={error} />
      <PrimaryButton label={income ? "Sí, ya lo recibí" : "Sí, ya lo pagué"} busy={saving} onPress={submit} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ metas
const GOAL_IDEAS = ["Navidad", "Útiles escolares", "Emergencias", "Viaje", "Arreglo de la casa"];

function GoalForm({ today, send, onClose, onDone, goal }: Props & { goal?: Goal }) {
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? String(Number(goal.target_amount)) : "");
  const [targetOn, setTargetOn] = useState(goal?.target_on ? dateOnly(goal.target_on) : "");
  const { saving, error, setError, run } = useSubmit(onDone);
  const submit = () => {
    const value = parseAmount(target);
    if (!name.trim()) return setError("Escribe para qué estás ahorrando.");
    if (value === null) return setError("Escribe cuánto necesitas, por ejemplo 300.");
    const body = { name: name.trim(), targetAmount: value, targetOn: targetOn || undefined };
    void run(() => (goal ? send(`goals/${goal.id}`, body, "PUT") : send("goals", body)), goal ? "Meta actualizada." : "Meta creada.");
  };
  return (
    <Sheet visible title={goal ? "Editar meta" : "Nueva meta de ahorro"} subtitle="Lo que apartes sigue en tu cuenta y ganando interés; solo queda reservado para esto." busy={saving} onClose={onClose}>
      <Field label="¿Para qué estás ahorrando?">
        <TextBox value={name} onChangeText={setName} placeholder="Ej.: Útiles escolares" maxLength={80} accessibilityLabel="Nombre de la meta" />
        {!goal && !name ? <Chips items={GOAL_IDEAS.map((idea) => ({ key: idea, label: idea }))} onPick={setName} /> : null}
      </Field>
      <Field label="¿Cuánto necesitas?">
        <MoneyBox value={target} onChange={setTarget} />
      </Field>
      <Field label="¿Para cuándo? (opcional)" hint="Con fecha te decimos cuánto apartar cada mes.">
        <DateField value={targetOn} onChange={setTargetOn} today={today} min={today} optional />
      </Field>
      <FormError text={error} />
      <PrimaryButton label={goal ? "Guardar" : "Crear meta"} busy={saving} onPress={submit} />
    </Sheet>
  );
}

function GoalMoveForm({ data, send, onClose, onDone, goal, kind }: Props & { goal: Goal; kind: "deposit" | "withdrawal" }) {
  const deposit = kind === "deposit";
  const free = Math.max(data.goals?.free ?? 0, 0);
  const suggested = deposit ? Math.min(goal.plan.perMonth ?? goal.plan.remaining, free) : goal.plan.saved;
  const [amount, setAmount] = useState(suggested > 0 ? String(suggested) : "");
  const [note, setNote] = useState("");
  const { saving, error, setError, run } = useSubmit(onDone);
  const submit = () => {
    const value = parseAmount(amount);
    if (value === null) return setError("Escribe un monto válido, por ejemplo 20.");
    void run(() => send(`goals/${goal.id}/movements`, { kind, amount: value, note: note.trim() || undefined }), deposit ? "Dinero apartado." : "Dinero liberado.");
  };
  return (
    <Sheet
      visible
      title={deposit ? `Apartar para ${goal.name}` : `Sacar de ${goal.name}`}
      subtitle={deposit ? `Tienes ${money(free)} libres. El dinero no sale de tu cuenta: queda reservado.` : `Tiene ${money(goal.plan.saved)} apartados. Lo que saques vuelve a quedar libre.`}
      busy={saving}
      onClose={onClose}
    >
      <Field label="¿Cuánto?" hint={deposit && goal.plan.perMonth ? `Para llegar a tiempo, aparta ${money(goal.plan.perMonth)} al mes.` : undefined}>
        <MoneyBox value={amount} onChange={setAmount} autoFocus />
      </Field>
      <Field label="Nota (opcional)">
        <TextBox value={note} onChangeText={setNote} maxLength={255} placeholder={deposit ? "Ej.: De la quincena" : "Ej.: Compré los útiles"} accessibilityLabel="Nota" />
      </Field>
      {!deposit ? <Note>Cuando gastes ese dinero, regístralo como un gasto.</Note> : null}
      <FormError text={error} />
      <PrimaryButton label={deposit ? "Apartar" : "Sacar"} busy={saving} onPress={submit} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ préstamos que diste
function LoanForm({ today, send, onClose, onDone }: Props) {
  const [borrowerName, setBorrowerName] = useState("");
  const [amount, setAmount] = useState("");
  const [lentOn, setLentOn] = useState(today);
  const [reminderOn, setReminderOn] = useState("");
  const [description, setDescription] = useState("");
  const { saving, error, setError, run } = useSubmit(onDone);
  const submit = () => {
    const value = parseAmount(amount);
    if (!borrowerName.trim()) return setError("Escribe a quién le prestaste.");
    if (value === null) return setError("Escribe un monto válido, por ejemplo 50.");
    void run(() => send("loans", { borrowerName: borrowerName.trim(), amount: value, lentOn, reminderOn: reminderOn || undefined, description: description.trim() || undefined }), "Préstamo registrado.");
  };
  return (
    <Sheet visible title="Le presté dinero a alguien" subtitle="Sale de tu saldo hoy y vuelve con cada abono." busy={saving} onClose={onClose}>
      <Field label="¿A quién?">
        <TextBox value={borrowerName} onChangeText={setBorrowerName} maxLength={120} placeholder="Nombre de la persona" accessibilityLabel="A quién le prestaste" />
      </Field>
      <Field label="¿Cuánto?">
        <MoneyBox value={amount} onChange={setAmount} />
      </Field>
      <Field label="¿Qué día se lo diste?">
        <DateField value={lentOn} onChange={setLentOn} today={today} max={today} />
      </Field>
      <Field label="Para qué (opcional)">
        <TextBox value={description} onChangeText={setDescription} maxLength={255} accessibilityLabel="Concepto" />
      </Field>
      <Field label="Recordarme cobrar desde (opcional)">
        <DateField value={reminderOn} onChange={setReminderOn} today={today} optional />
      </Field>
      <FormError text={error} />
      <PrimaryButton label="Guardar préstamo" busy={saving} onPress={submit} />
    </Sheet>
  );
}

function LoanPaymentForm({ today, send, onClose, onDone, loan }: Props & { loan: PersonalLoan }) {
  const outstanding = Number(loan.outstanding_amount);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [notes, setNotes] = useState("");
  // Clave de idempotencia: un doble toque o un reintento no registra el abono dos veces.
  const [key] = useState(() => requestId());
  const { saving, error, setError, run } = useSubmit(onDone);
  const submit = () => {
    const value = parseAmount(amount);
    if (value === null || value > outstanding) return setError(`Escribe un abono de hasta ${money(outstanding)}.`);
    void run(() => send(`loans/${loan.id}/payments`, { amount: value, paidOn, notes: notes.trim() || undefined, requestId: key }), "Abono registrado.");
  };
  return (
    <Sheet visible title="Me devolvieron dinero" subtitle={`${loan.borrower_name} · te debe ${money(outstanding)}`} busy={saving} onClose={onClose}>
      <Field label="¿Cuánto te devolvió?">
        <MoneyBox value={amount} onChange={setAmount} autoFocus />
        <Chips items={[{ key: String(outstanding), label: `Todo: ${money(outstanding)}` }]} onPick={setAmount} />
      </Field>
      <Field label="¿Qué día?">
        <DateField value={paidOn} onChange={setPaidOn} today={today} max={today} />
      </Field>
      <Field label="Nota (opcional)">
        <TextBox value={notes} onChangeText={setNotes} maxLength={500} accessibilityLabel="Nota" />
      </Field>
      <FormError text={error} />
      <PrimaryButton label="Registrar abono" busy={saving} onPress={submit} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ posponer y confirmar
function PostponeForm({ send, onClose, onDone, title, subtitle, path }: Props & { title: string; subtitle: string; path: string }) {
  const [days, setDays] = useState("3");
  const { saving, error, setError, run } = useSubmit(onDone);
  const submit = () => {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1 || n > 365) return setError("Elige de 1 a 365 días.");
    void run(() => send(path, { days: n }), "Te lo recordamos más tarde.");
  };
  return (
    <Sheet visible title={title} subtitle={subtitle} busy={saving} onClose={onClose}>
      <Field label="¿Dentro de cuántos días?">
        <Chips items={["1", "3", "7", "15", "30"].map((d) => ({ key: d, label: d === "1" ? "1 día" : `${d} días` }))} selected={days} onPick={setDays} />
      </Field>
      <FormError text={error} />
      <PrimaryButton label="Recordarme después" busy={saving} onPress={submit} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ grupos que administra
type AvailableGroup = { id: string; name: string; linked: boolean };

/** Como GroupsDialog de la web: la caja de un grupo que administra se suma a su total. */
function GroupsForm({ data, send, get, onClose, onDone, onSwitch }: Props) {
  const [available, setAvailable] = useState<AvailableGroup[] | null>(null);
  const [picked, setPicked] = useState("");
  const { saving, error, setError, run } = useSubmit(onDone);
  useEffect(() => {
    let alive = true;
    get("groups")
      .then((rows) => alive && setAvailable(Array.isArray(rows) ? (rows as AvailableGroup[]) : []))
      .catch(() => alive && setAvailable([]));
    return () => {
      alive = false;
    };
  }, [get]);
  const linkable = (available ?? []).filter((g) => !g.linked);
  const submit = () => {
    if (!picked) return setError("Elige un grupo.");
    void run(() => send("groups", { groupId: picked }), "Grupo sumado a tu total.");
  };
  return (
    <Sheet visible title="Grupos que administras" subtitle="Su caja se suma a tu total bajo gestión, separada de tu dinero personal." busy={saving} onClose={onClose}>
      {data.linked_groups.length ? (
        <View style={{ gap: 8 }}>
          {data.linked_groups.map((g) => (
            <View key={g.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#F6F5F0", borderRadius: 16, padding: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#13251A" }}>{g.name}</Text>
                <Text style={{ fontSize: 13, color: "#5B6B60" }}>Caja {money(Number(g.capital_available) || 0)}</Text>
              </View>
              <GhostButton label="Quitar" onPress={() => onSwitch?.({ type: "unlinkGroup", group: { id: g.id, name: g.name } })} disabled={saving} />
            </View>
          ))}
        </View>
      ) : (
        <Note>Todavía no sumas ningún grupo.</Note>
      )}
      {available === null ? (
        <Note>Buscando tus grupos…</Note>
      ) : linkable.length ? (
        <>
          <Field label="Sumar un grupo">
            <Chips items={linkable.map((g) => ({ key: g.id, label: g.name }))} selected={picked} onPick={(id) => setPicked(id === picked ? "" : id)} />
          </Field>
          <FormError text={error} />
          <PrimaryButton label="Sumar a mi total" busy={saving} disabled={!picked} onPress={submit} />
        </>
      ) : (
        <Note>{data.linked_groups.length ? "No administras otro grupo para sumar." : "Solo se puede sumar un grupo del que eres administrador, y cada grupo se suma a una sola persona."}</Note>
      )}
    </Sheet>
  );
}

function ConfirmForm({ dialog, send, onClose, onDone }: Props) {
  const { saving, error, run } = useSubmit(onDone);
  let copy: { title: string; text: string; button: string; danger?: boolean; go: () => Promise<unknown>; done: string };
  if (dialog.type === "confirmObligation") {
    const o = dialog.obligation;
    copy = { title: "¿Ya pagaste esto?", text: `${o.description} · ${money(Number(o.amount))}, del ${longDay(dateOnly(o.due_on))}. Se resta de tu saldo y queda en tus movimientos.`, button: "Sí, ya pagué", go: () => send(`obligations/${o.id}/confirm`, { dueOn: dateOnly(o.due_on) }), done: "Pago confirmado." };
  } else if (dialog.type === "deleteObligation") {
    const o = dialog.obligation;
    copy = { title: "¿Quitar este pago?", text: o.frequency === "one_time" ? `${o.description} ya no aparecerá en tus planes.` : `Se quita el pago del ${longDay(dateOnly(o.due_on))} de ${o.description}.`, button: "Sí, quitarlo", danger: true, go: () => send(`obligations/${o.id}/deactivate`, { dueOn: dateOnly(o.due_on) }), done: "Pago quitado." };
  } else if (dialog.type === "cancelPlan") {
    const p = dialog.plan;
    copy = { title: "¿Cancelar este plan?", text: `${p.description} · ${money(Number(p.amount))}. Tu saldo no cambia.`, button: "Sí, cancelarlo", danger: true, go: () => send(`plans/${p.id}/cancel`, {}), done: "Plan cancelado." };
  } else if (dialog.type === "unlinkGroup") {
    const g = dialog.group;
    copy = { title: `¿Quitar ${g.name}?`, text: `La caja de ${g.name} deja de sumarse a tu total bajo gestión. El grupo no cambia en nada.`, button: "Sí, quitarlo", danger: true, go: () => send(`groups/${g.id}/unlink`, {}), done: "Grupo quitado de tu total." };
  } else if (dialog.type === "archiveGoal") {
    const g = dialog.goal;
    copy = { title: `¿Archivar «${g.name}»?`, text: g.plan.saved > 0 ? `Los ${money(g.plan.saved)} apartados vuelven a quedar libres.` : "Deja de aparecer en tus metas.", button: "Sí, archivarla", danger: true, go: () => send(`goals/${g.id}/archive`, {}), done: "Meta archivada." };
  } else {
    return null;
  }
  return (
    <Sheet visible title={copy.title} busy={saving} onClose={onClose}>
      <Text style={{ fontSize: 16, color: "#4B5A50", lineHeight: 23 }}>{copy.text}</Text>
      <FormError text={error} />
      <View style={{ gap: 4 }}>
        <PrimaryButton label={copy.button} tone={copy.danger ? "danger" : "forest"} busy={saving} onPress={() => void run(copy.go, copy.done)} />
        <GhostButton label="No, volver" onPress={onClose} disabled={saving} />
      </View>
    </Sheet>
  );
}
