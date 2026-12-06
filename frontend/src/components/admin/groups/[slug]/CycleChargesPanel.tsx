'use client';

import { useMemo, useState } from 'react';
import { CalendarRange, Check, Gift, Landmark, PiggyBank, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { formatMemberName } from '@/lib/memberName';
import {
    CONCEPT_NAMES,
    CYCLE_CONCEPTS,
    MONTH_SHORT,
    agasajoDeadline,
    allowedMonths,
    conceptsFor,
    cycleChargesPayload,
    cycleTerms,
    defaultPlan,
    describeMonths,
    summarizePlan,
    yearlyTotalFor,
    type CycleConcept,
    type CyclePlan,
    type ExistingCharge,
    type PlanMember,
} from '@/lib/cycleChargePlan';

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

// Un color por concepto, el mismo en la tarjeta, la columna y el resumen.
const TONE: Record<CycleConcept, { bar: string; chipOn: string; soft: string; text: string; icon: typeof PiggyBank }> = {
    fee: { bar: 'bg-[#1E4D2B]', chipOn: 'bg-[#1E4D2B] text-[#F6F5F0] border-[#1E4D2B]', soft: 'bg-[#E7F0E9]', text: 'text-[#1E4D2B]', icon: PiggyBank },
    adminFee: { bar: 'bg-[#3E6B8A]', chipOn: 'bg-[#3E6B8A] text-white border-[#3E6B8A]', soft: 'bg-[#E4EDF3]', text: 'text-[#2F5671]', icon: Landmark },
    agasajo: { bar: 'bg-[#C9A24A]', chipOn: 'bg-[#C9A24A] text-[#1E2A12] border-[#C9A24A]', soft: 'bg-[#F5EBD3]', text: 'text-[#7A5A14]', icon: Gift },
};

interface RosterMember {
    id?: string;
    user_id?: string;
    first_name?: string;
    middle_name?: string;
    last_name?: string;
    second_last_name?: string;
    status?: string;
    is_soma?: boolean;
}

/**
 * «Crear valores del año» (Caja): cuota, gestión y agasajo en un solo paso. Arriba se elige qué
 * se cobra (los meses de cada concepto y si va el agasajo); abajo, a quién le toca cada concepto.
 * Lo que ya existe no se duplica: el resumen lo cuenta aparte y el backend lo salta.
 */
export default function CycleChargesPanel({ groupSlug, cycleYear, groupConfig, roster, fees, onClose, onCreated }: {
    groupSlug: string;
    cycleYear: number;
    groupConfig: unknown;
    roster: RosterMember[];
    fees: ExistingCharge[];
    onClose: () => void;
    onCreated: () => void;
}) {
    const terms = useMemo(() => cycleTerms(groupConfig as Parameters<typeof cycleTerms>[0]), [groupConfig]);
    const members = useMemo<PlanMember[]>(() => roster
        .map((m) => ({
            id: m.user_id || m.id || '',
            name: formatMemberName({ first_name: m.first_name ?? '', middle_name: m.middle_name, last_name: m.last_name ?? '', second_last_name: m.second_last_name }).toLowerCase(),
            isSoma: m.is_soma === true,
            inactive: m.status === 'suspended' || m.status === 'settled',
        }))
        .filter((m) => m.id)
        .sort((a, b) => Number(a.inactive) - Number(b.inactive) || Number(b.isSoma) - Number(a.isSoma) || a.name.localeCompare(b.name)), [roster]);
    const [plan, setPlan] = useState<CyclePlan>(() => defaultPlan(terms, members, cycleYear, fees));
    const [search, setSearch] = useState('');
    const [busy, setBusy] = useState(false);

    const summary = useMemo(() => summarizePlan(plan, terms, cycleYear, fees), [plan, terms, cycleYear, fees]);
    const existingByMember = useMemo(() => {
        const count = new Map<string, number>();
        for (const c of fees) if (['fee', 'adminFee', 'agasajo'].includes(c.type) && c.period?.startsWith(`${cycleYear}-`)) count.set(c.user_id, (count.get(c.user_id) ?? 0) + 1);
        return count;
    }, [fees, cycleYear]);
    const active = members.filter((m) => !m.inactive);
    const visible = members.filter((m) => !search.trim() || m.name.includes(search.trim().toLowerCase()));

    const toggleMonth = (concept: 'fee' | 'adminFee', month: number) => setPlan((p) => {
        const key = concept === 'fee' ? 'feeMonths' : 'adminFeeMonths';
        const has = p[key].includes(month);
        return { ...p, [key]: has ? p[key].filter((m) => m !== month) : [...p[key], month].sort((a, b) => a - b) };
    });
    const setMonths = (concept: 'fee' | 'adminFee', months: number[]) =>
        setPlan((p) => ({ ...p, [concept === 'fee' ? 'feeMonths' : 'adminFeeMonths']: months }));
    const toggleMemberConcept = (id: string, concept: CycleConcept) => setPlan((p) => {
        const current = p.members[id] ?? [];
        const next = current.includes(concept) ? current.filter((c) => c !== concept) : [...current, concept];
        return { ...p, members: { ...p.members, [id]: next } };
    });
    const columnOn = (concept: CycleConcept) => {
        const eligible = active.filter((m) => conceptsFor(m, terms).includes(concept));
        return eligible.length > 0 && eligible.every((m) => plan.members[m.id]?.includes(concept));
    };
    const toggleColumn = (concept: CycleConcept) => setPlan((p) => {
        const turnOn = !columnOn(concept);
        const membersPlan = { ...p.members };
        for (const m of active) {
            if (!conceptsFor(m, terms).includes(concept)) continue;
            const current = membersPlan[m.id] ?? [];
            membersPlan[m.id] = turnOn ? [...new Set([...current, concept])] : current.filter((c) => c !== concept);
        }
        return { ...p, members: membersPlan };
    });

    async function create() {
        if (!summary.fresh || busy) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupSlug)}/cycle-charges`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(cycleChargesPayload(plan, cycleYear)),
            });
            const body = await res.json().catch(() => null) as { created?: number; existing?: number } | null;
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudieron crear los valores'));
            const created = body?.created ?? summary.fresh;
            toast.success(`${created} valores creados${body?.existing ? ` · ${body.existing} ya existían` : ''}`);
            onCreated();
            onClose();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudieron crear los valores');
        } finally {
            setBusy(false);
        }
    }

    const monthCard = (concept: 'fee' | 'adminFee') => {
        const t = terms[concept];
        const tone = TONE[concept];
        const Icon = tone.icon;
        const allowed = allowedMonths(terms, concept);
        const chosen = concept === 'fee' ? plan.feeMonths : plan.adminFeeMonths;
        return (
            <section key={concept} aria-label={CONCEPT_NAMES[concept]} className={`relative overflow-hidden rounded-2xl border border-[#DCE3DD] bg-white p-4 ${t.enabled ? '' : 'opacity-60'}`}>
                <span className={`absolute inset-y-0 left-0 w-1.5 ${tone.bar}`} aria-hidden="true" />
                <div className="flex items-start gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone.soft} ${tone.text}`} aria-hidden="true"><Icon size={20} /></span>
                    <div className="min-w-0 flex-1">
                        <h3 className="font-display text-base font-extrabold">{CONCEPT_NAMES[concept]}</h3>
                        <p className="text-sm text-[#4B5A50]">
                            {t.enabled ? <><strong className="text-[#13251A]">{money(t.amount)}</strong> al mes · vence el {t.dueDay}</> : 'Apagada en Configuración'}
                        </p>
                    </div>
                </div>
                {t.enabled && (
                    <>
                        <div className="mt-3 grid grid-cols-6 gap-1.5" role="group" aria-label={`Meses de ${CONCEPT_NAMES[concept].toLowerCase()}`}>
                            {MONTH_SHORT.map((label, month) => {
                                const can = allowed.includes(month);
                                const on = chosen.includes(month);
                                return (
                                    <button key={label} type="button" disabled={!can} aria-pressed={on} onClick={() => toggleMonth(concept, month)}
                                        title={can ? undefined : 'Este grupo no cobra cuota en diciembre'}
                                        className={`min-h-11 rounded-xl border text-sm font-bold transition sm:min-h-9 ${!can ? 'cursor-not-allowed border-dashed border-[#DCE3DD] text-[#B9C4BC] line-through' : on ? tone.chipOn : 'border-[#DCE3DD] bg-white text-[#4B5A50] hover:border-[#9FB1A4]'}`}>
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#4B5A50]">{chosen.length} {chosen.length === 1 ? 'mes' : 'meses'}: {describeMonths(chosen)}</span>
                            <button type="button" onClick={() => setMonths(concept, chosen.length === allowed.length ? [] : allowed)} className={`min-h-11 shrink-0 rounded-lg px-2 font-bold sm:min-h-0 ${tone.text} hover:underline`}>
                                {chosen.length === allowed.length ? 'Ninguno' : 'Todo el año'}
                            </button>
                        </div>
                        {concept === 'fee' && terms.fee.skipDecember && (
                            <p className="mt-1 text-xs text-[#4B5A50]">Sin cuota en diciembre: es el mes de la entrega.</p>
                        )}
                    </>
                )}
            </section>
        );
    };

    const agasajoCard = () => {
        const t = terms.agasajo;
        const tone = TONE.agasajo;
        return (
            <section aria-label="Agasajo" className={`relative overflow-hidden rounded-2xl border border-[#DCE3DD] bg-white p-4 ${t.enabled ? '' : 'opacity-60'}`}>
                <span className={`absolute inset-y-0 left-0 w-1.5 ${tone.bar}`} aria-hidden="true" />
                <div className="flex items-start gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone.soft} ${tone.text}`} aria-hidden="true"><Gift size={20} /></span>
                    <div className="min-w-0 flex-1">
                        <h3 className="font-display text-base font-extrabold">Agasajo</h3>
                        <p className="text-sm text-[#4B5A50]">
                            {t.enabled ? <><strong className="text-[#13251A]">{money(t.amount)}</strong> una vez · hasta el {agasajoDeadline(terms)}</> : 'Apagado en Configuración'}
                        </p>
                    </div>
                    {t.enabled && (
                        <button type="button" role="switch" aria-checked={plan.agasajo} aria-label="Crear el agasajo"
                            onClick={() => setPlan((p) => ({ ...p, agasajo: !p.agasajo }))}
                            className={`relative h-8 w-14 shrink-0 rounded-full transition ${plan.agasajo ? 'bg-[#C9A24A]' : 'bg-[#DCE3DD]'}`}>
                            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${plan.agasajo ? 'left-7' : 'left-1'}`} />
                        </button>
                    )}
                </div>
                {t.enabled && (
                    <>
                        {/* El plazo del agasajo, dibujado: se abona de enero a su último mes. */}
                        <div className="mt-3" aria-hidden="true">
                            <div className="grid grid-cols-12 gap-0.5">
                                {MONTH_SHORT.map((label, month) => (
                                    <div key={label} className={`h-7 ${month <= t.dueMonth ? (plan.agasajo ? 'bg-[#C9A24A]' : 'bg-[#E6DDC6]') : 'bg-[#EEF1EE]'} ${month === 0 ? 'rounded-l-lg' : ''} ${month === t.dueMonth ? 'rounded-r-lg' : ''} ${month === 11 && t.dueMonth < 11 ? 'rounded-r-lg' : ''}`} />
                                ))}
                            </div>
                            <div className="mt-1 grid grid-cols-12 gap-0.5 text-center text-[11px] font-bold text-[#4B5A50]">
                                {MONTH_SHORT.map((label, month) => <span key={label} className={month <= t.dueMonth ? 'text-[#7A5A14]' : ''}>{label[0]}</span>)}
                            </div>
                        </div>
                        <p className="mt-2 text-xs leading-snug text-[#4B5A50]">
                            Se puede pagar por partes desde enero. Multa solo si el {agasajoDeadline(terms)} no está completo.
                        </p>
                    </>
                )}
            </section>
        );
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="cycle-charges-title">
            <div className="absolute inset-0 bg-[#13251A]/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative flex h-dvh w-full max-w-5xl flex-col overflow-hidden bg-[#F6F5F0] text-[#13251A] shadow-2xl sm:h-auto sm:max-h-[92dvh] sm:rounded-3xl">
                <header className="flex items-start gap-3 bg-[#1E4D2B] px-5 py-4 text-[#F6F5F0]">
                    <span className="mt-0.5 hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#C9A24A] text-[#1E2A12] sm:flex" aria-hidden="true"><CalendarRange size={22} /></span>
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#C9A24A]">Caja · Ciclo {cycleYear}</p>
                        <h2 id="cycle-charges-title" className="font-display text-xl font-extrabold">Crear valores del año</h2>
                        <p className="text-sm text-[#D9E5DC]">Cuota, gestión y agasajo en un solo paso. Lo que ya existe no se duplica.</p>
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"><X size={20} /></button>
                </header>

                <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
                    <h3 className="mb-2 text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">1 · Qué se cobra</h3>
                    <div className="grid gap-3 lg:grid-cols-3">
                        {monthCard('fee')}
                        {monthCard('adminFee')}
                        {agasajoCard()}
                    </div>

                    <div className="mb-2 mt-6 flex flex-wrap items-end justify-between gap-2">
                        <h3 className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">2 · A quién · {active.length} socios activos</h3>
                        <div className="relative w-full sm:w-64">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C8A80]" aria-hidden="true" />
                            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar socio…" aria-label="Buscar socio"
                                className="min-h-11 w-full rounded-xl border border-[#DCE3DD] bg-white pl-9 pr-3 text-base focus:border-[#1E4D2B] focus:outline-none sm:min-h-10 sm:text-sm" />
                        </div>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-[#DCE3DD] bg-white">
                        <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,3rem)] items-center gap-1 border-b border-[#DCE3DD] bg-[#EEF1EE] px-3 py-2 sm:grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)_6rem]">
                            <span className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">Socio</span>
                            {CYCLE_CONCEPTS.map((c) => (
                                <button key={c} type="button" disabled={!terms[c].enabled} onClick={() => toggleColumn(c)}
                                    title={columnOn(c) ? `Quitar ${CONCEPT_NAMES[c].toLowerCase()} a todos` : `Poner ${CONCEPT_NAMES[c].toLowerCase()} a todos`}
                                    className={`min-h-11 rounded-lg text-center text-[11px] font-extrabold uppercase leading-tight tracking-[0.04em] disabled:opacity-40 sm:min-h-9 sm:text-xs ${TONE[c].text} hover:bg-white`}>
                                    {c === 'fee' ? 'Cuota' : CONCEPT_NAMES[c]}
                                </button>
                            ))}
                            <span className="hidden text-right text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50] sm:block">En el año</span>
                        </div>
                        <ul className="divide-y divide-[#EEF1EE]">
                            {visible.map((m) => {
                                const eligible = conceptsFor(m, terms);
                                const chosen = plan.members[m.id] ?? [];
                                const existing = existingByMember.get(m.id) ?? 0;
                                return (
                                    <li key={m.id} className={`grid grid-cols-[minmax(0,1fr)_repeat(3,3rem)] items-center gap-1 px-3 py-1.5 sm:grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)_6rem] ${m.inactive ? 'bg-[#F6F5F0] text-[#7C8A80]' : ''}`}>
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-bold capitalize">{m.isSoma ? 'SOMA' : m.name}</p>
                                            <p className="truncate text-xs text-[#4B5A50]">
                                                {m.inactive ? 'Suspendido: no se le crean valores'
                                                    : m.isSoma ? 'Ahorra con el grupo; no paga gestión'
                                                        : existing ? `Ya tiene ${existing} ${existing === 1 ? 'valor' : 'valores'}` : 'Sin valores todavía'}
                                            </p>
                                        </div>
                                        {CYCLE_CONCEPTS.map((c) => {
                                            const can = !m.inactive && eligible.includes(c);
                                            const on = can && chosen.includes(c);
                                            return (
                                                <div key={c} className="flex justify-center">
                                                    {can ? (
                                                        <button type="button" aria-pressed={on} aria-label={`${CONCEPT_NAMES[c]} para ${m.isSoma ? 'SOMA' : m.name}`} onClick={() => toggleMemberConcept(m.id, c)}
                                                            className={`flex h-11 w-11 items-center justify-center rounded-xl border-2 transition sm:h-9 sm:w-9 ${on ? TONE[c].chipOn : 'border-[#DCE3DD] bg-white text-transparent hover:border-[#9FB1A4]'}`}>
                                                            <Check size={18} strokeWidth={3} />
                                                        </button>
                                                    ) : <span className="text-[#B9C4BC]" aria-hidden="true">—</span>}
                                                </div>
                                            );
                                        })}
                                        <p className="hidden text-right font-mono text-sm font-bold tabular-nums sm:block">{m.inactive ? '—' : money(yearlyTotalFor(chosen, plan, terms))}</p>
                                    </li>
                                );
                            })}
                            {visible.length === 0 && <li className="px-3 py-6 text-center text-sm text-[#4B5A50]">Nadie con ese nombre.</li>}
                        </ul>
                    </div>
                </div>

                <footer className="flex flex-col gap-3 border-t border-[#DCE3DD] bg-white px-4 py-3 sm:flex-row sm:items-center sm:px-5">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm">
                            <strong className="font-display text-lg font-extrabold">{summary.fresh}</strong> {summary.fresh === 1 ? 'valor nuevo' : 'valores nuevos'}
                            {summary.fresh > 0 && <> para {summary.members} {summary.members === 1 ? 'socio' : 'socios'} · <strong>{money(summary.total)}</strong> en el año</>}
                        </p>
                        <p className="flex flex-wrap gap-x-3 text-xs text-[#4B5A50]">
                            {CYCLE_CONCEPTS.filter((c) => summary.byType[c] > 0).map((c) => (
                                <span key={c} className="inline-flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${TONE[c].bar}`} aria-hidden="true" />{summary.byType[c]} {c === 'fee' ? 'cuotas' : c === 'adminFee' ? 'gestión' : 'agasajo'}</span>
                            ))}
                            {summary.already > 0 && <span>{summary.already} ya {summary.already === 1 ? 'existía y se salta' : 'existían y se saltan'}</span>}
                        </p>
                    </div>
                    <div className="flex gap-2">
                        <button type="button" onClick={onClose} className="min-h-11 flex-1 rounded-xl px-4 font-bold text-[#4B5A50] hover:bg-[#EEF1EE] sm:flex-none">Cancelar</button>
                        <button type="button" onClick={create} disabled={!summary.fresh || busy}
                            className="min-h-11 flex-1 rounded-xl bg-[#1E4D2B] px-5 font-bold text-[#F6F5F0] shadow-sm hover:bg-[#173C21] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none">
                            {busy ? 'Creando…' : summary.fresh ? `Crear ${summary.fresh} ${summary.fresh === 1 ? 'valor' : 'valores'}` : 'Nada nuevo que crear'}
                        </button>
                    </div>
                </footer>
            </div>
        </div>
    );
}
