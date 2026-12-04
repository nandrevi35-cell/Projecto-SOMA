"use client";

import { AlertTriangle, MoreHorizontal, PartyPopper, Plus, Target } from "lucide-react";
import { fmt, fmtBalance, formatDate } from "./format";
import type { Dashboard, Goal, GoalsBlock, PageActions } from "./types";

// Metas de ahorro con la paleta de marca: verde bosque = tu dinero libre, dorado = lo apartado
// para una meta. El avance de cada meta es un anillo dorado (un solo dato, un solo tono).
const FOREST = "#1E4D2B";
const GOLD = "#C9A24A";

const monthName = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString("es-EC", { month: "long", year: "numeric" });

export function ProgressRing({ progress, size = 72, label }: { progress: number; size?: number; label: string }) {
  const stroke = Math.max(6, Math.round(size / 10));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.round(progress * 100);
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#EFE7D2" strokeWidth={stroke} />
      {progress > 0 && (
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={GOLD} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${Math.max(0.001, progress) * circumference} ${circumference}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      )}
      <text x="50%" y="50%" dy="0.35em" textAnchor="middle" fill="#13251A" className="font-display font-semibold" fontSize={size / 4.2}>{pct} %</text>
    </svg>
  );
}

/** Lo que dice la meta en una frase: cuánto apartar, si ya se logró o si se atrasó. */
export function goalSentence(goal: Goal) {
  const { plan } = goal;
  if (plan.achieved) return "¡Lo lograste! Ya tienes todo lo que necesitabas.";
  if (plan.late) return `La fecha pasó. Te faltan ${fmt(plan.remaining)}.`;
  if (plan.perMonth != null && goal.target_on) {
    return plan.monthsLeft === 1
      ? `Aparta ${fmt(plan.perMonth)} este mes para llegar.`
      : `Aparta ${fmt(plan.perMonth)} al mes hasta ${monthName(goal.target_on)}.`;
  }
  return `Te faltan ${fmt(plan.remaining)}.`;
}

/** Tu saldo partido en dos: lo apartado para metas y lo libre para gastar. */
export function SavedVsFree({ block, balance }: { block: GoalsBlock; balance: number }) {
  const saved = Math.max(0, block.totalSaved);
  const free = Math.max(0, block.free);
  const total = saved + free || 1;
  return (
    <div>
      <div role="img" aria-label={`De tu saldo de ${fmtBalance(balance)}: ${fmt(saved)} apartados para metas y ${fmt(free)} libres`} className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-slate-100">
        {saved > 0 && <div className="rounded-full" style={{ width: `${(saved / total) * 100}%`, background: GOLD }} />}
        {free > 0 && <div className="rounded-full" style={{ width: `${(free / total) * 100}%`, background: FOREST }} />}
      </div>
      <dl className="mt-2.5 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="flex items-center gap-1.5 text-xs text-slate-500"><span className="h-2 w-2 rounded-full" style={{ background: GOLD }} />Apartado para metas</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{fmt(saved)}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs text-slate-500"><span className="h-2 w-2 rounded-full" style={{ background: FOREST }} />Libre para gastar</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{fmtBalance(block.free)}</dd>
        </div>
      </dl>
      {block.shortfall > 0 && (
        <p className="mt-3 flex items-start gap-2 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Tu saldo bajó de lo que tienes apartado: faltan {fmt(block.shortfall)}. Saca dinero de alguna meta o registra lo que entró.
        </p>
      )}
    </div>
  );
}

function GoalCard({ goal, actions }: { goal: Goal; actions: PageActions }) {
  const { plan } = goal;
  return (
    <li className="flex min-w-0 flex-col rounded-3xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
      <div className="flex items-start gap-4">
        <ProgressRing progress={plan.progress} label={`${goal.name}: ${Math.round(plan.progress * 100)} % de ${fmt(goal.target_amount)}`} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0 break-words font-display text-lg font-semibold leading-tight tracking-tight text-[#13251A]">{goal.name}</h3>
            <details className="relative shrink-0">
              <summary aria-label={`Opciones de ${goal.name}`} className="-mr-2 -mt-2 flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
                <MoreHorizontal className="h-5 w-5" />
              </summary>
              <div className="absolute right-0 z-20 mt-1 w-52 rounded-2xl bg-white p-1.5 shadow-xl ring-1 ring-slate-900/10">
                <button type="button" onClick={() => actions.editGoal(goal)} className="min-h-11 w-full rounded-xl px-3 text-left text-sm text-slate-700 hover:bg-slate-50">Editar meta</button>
                <button type="button" onClick={() => actions.archiveGoal(goal)} className="min-h-11 w-full rounded-xl px-3 text-left text-sm text-rose-700 hover:bg-rose-50">Archivar meta</button>
              </div>
            </details>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            <strong className="font-semibold tabular-nums text-slate-900">{fmt(plan.saved)}</strong> de {fmt(goal.target_amount)}
          </p>
          {goal.target_on && <p className="text-xs text-slate-500">Para el {formatDate(goal.target_on)}</p>}
        </div>
      </div>

      <p className={`mt-4 flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-sm ${plan.achieved ? "bg-[#EEF4EF] text-[#1E4D2B]" : plan.late ? "bg-amber-50 text-amber-900" : "bg-[#F6F5F0] text-[#13251A]"}`}>
        {plan.achieved && <PartyPopper className="mt-0.5 h-4 w-4 shrink-0" />}
        {goalSentence(goal)}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => actions.moveGoal(goal, "deposit")} disabled={plan.achieved} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#C9A24A] px-3 text-sm font-bold text-[#13251A] transition hover:bg-[#D6B25C] disabled:cursor-not-allowed disabled:opacity-50">
          <Plus className="h-4 w-4" /> Apartar
        </button>
        <button type="button" onClick={() => actions.moveGoal(goal, "withdrawal")} disabled={plan.saved <= 0} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-3 text-sm font-semibold text-[#1E4D2B] ring-1 ring-[#1E4D2B]/25 transition hover:bg-[#F6F5F0] disabled:cursor-not-allowed disabled:opacity-50">
          {plan.achieved ? "Usar el dinero" : "Sacar"}
        </button>
      </div>

      {goal.movements.length > 0 && (
        <details className="group mt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-slate-500 [&::-webkit-details-marker]:hidden">Últimos movimientos de la meta</summary>
          <ul className="space-y-1.5 text-sm">
            {goal.movements.map((m) => (
              <li key={m.id} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-slate-600">{formatDate(m.moved_on)}{m.note ? ` · ${m.note}` : ""}</span>
                <span className={`shrink-0 font-semibold tabular-nums ${m.kind === "deposit" ? "text-[#8A6A1F]" : "text-slate-600"}`}>{m.kind === "deposit" ? "+" : "−"}{fmt(m.amount)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/** Pestaña Metas: cuánto de tu saldo está apartado y el avance de cada meta. */
export function GoalsPanel({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const block = data.goals;
  if (!block) {
    return <p className="rounded-3xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-900/[0.06]">Las metas no están disponibles por ahora. Intenta más tarde.</p>;
  }
  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold tracking-tight text-[#13251A]">Metas de ahorro</h2>
            <p className="mt-1 max-w-xl text-sm text-slate-500">Aparta dinero para lo que quieres lograr. No sale de tu cuenta ni deja de ganar interés: solo queda reservado.</p>
          </div>
          <button type="button" onClick={actions.newGoal} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1E4D2B] px-4 text-sm font-semibold text-white transition hover:bg-[#245A33]">
            <Plus className="h-4 w-4" /> Nueva meta
          </button>
        </div>
        {block.goals.length > 0 && <div className="mt-5"><SavedVsFree block={block} balance={data.summary.personal_balance} /></div>}
      </section>

      {block.goals.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {block.goals.map((goal) => <GoalCard key={goal.id} goal={goal} actions={actions} />)}
        </ul>
      ) : (
        <section className="flex flex-col items-center rounded-3xl bg-[#F6F5F0] px-6 py-12 text-center ring-1 ring-[#1E4D2B]/10">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#C9A24A] text-[#13251A]"><Target className="h-7 w-7" /></span>
          <p className="mt-4 font-display text-lg font-semibold text-[#13251A]">¿Para qué quieres ahorrar?</p>
          <p className="mt-1 max-w-sm text-sm text-slate-600">Ponle nombre, monto y fecha, y SOMA te dice cuánto apartar cada mes para llegar.</p>
          <button type="button" onClick={actions.newGoal} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1E4D2B] px-5 text-sm font-semibold text-white hover:bg-[#245A33]">
            <Plus className="h-4 w-4" /> Crear mi primera meta
          </button>
        </section>
      )}
    </div>
  );
}
