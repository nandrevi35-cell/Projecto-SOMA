'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, HeartHandshake, ShieldCheck, Sparkles, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { DotTexture, heroClass } from '@/components/capital/visuals';
import { EffectRow, SectionLabel, SettingDialog, SettingNote, SettingPanel, fieldClass, primaryButtonClass } from '../config/brand';
import { apiErrorMessage } from '@/lib/apiPayloads';
import {
    NOTIFICATION_MODE_LABEL, buildHouseholds, capitalizeRole, guaranteesByGuarantor,
    type ResponsibilitiesResponse, type ResponsibilityMember,
} from '@/lib/families';
import { formatPersonName } from '@/lib/memberName';

type Mode = 'own' | 'head_only' | 'both';

// Nombre completo («Apellidos - Nombres»), como en todos los paneles.
const shortName = (m: { firstName?: string; middleName?: string | null; lastName?: string; secondLastName?: string | null } | undefined) =>
    m ? formatPersonName(m).toLowerCase() : '';

async function postJson(url: string, body: unknown, fallback: string) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), fallback));
    return res.json().catch(() => null) as Promise<unknown>;
}

/**
 * Pestaña «Responsables» del grupo (docs/familias-y-avales.md): a quién le llegan los avisos de
 * quién (con sugerencias por parentesco, registrados en Miembros fuera del grupo) y quién avala
 * a cada socio nuevo.
 */
export default function ResponsibilitiesTab({ groupSlug, onChanged }: { groupSlug: string; onChanged?: () => void }) {
    const [data, setData] = useState<ResponsibilitiesResponse | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [dismissed, setDismissed] = useState<Set<string>>(new Set());
    const [routeDraft, setRouteDraft] = useState<{ userId: string; headId: string; mode: Mode } | null>(null);
    const [guarantorDraft, setGuarantorDraft] = useState<{ userId: string; guarantorId: string } | null>(null);
    const base = `/api/admin/groups/${encodeURIComponent(groupSlug)}`;

    const load = useCallback(async () => {
        try {
            const res = await fetch(`${base}/responsibilities`, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            setData(await res.json() as ResponsibilitiesResponse);
            setFailed(false);
        } catch { setFailed(true); }
    }, [base]);
    useEffect(() => { void load(); }, [load]);

    const members = useMemo(() => data?.members ?? [], [data]);
    const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
    const households = useMemo(() => buildHouseholds(members), [members]);
    const guarantees = useMemo(() => guaranteesByGuarantor(members), [members]);
    const eligible = useMemo(() => members.filter((m) => m.canGuarantee.eligible), [members]);
    const newWithout = members.filter((m) => m.isNew && !m.guarantorId);
    const suggestions = (data?.suggestions ?? []).filter((s) => !dismissed.has(s.userId));

    const run = async (key: string, work: () => Promise<void>, ok: string): Promise<boolean> => {
        setBusy(key);
        try {
            await work();
            toast.success(ok);
            await load();
            onChanged?.();
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
            return false;
        } finally { setBusy(null); }
    };

    const route = (userId: string, headId: string | null, mode: Mode) => run(`route:${userId}`, async () => {
        if (headId) {
            await postJson(`${base}/members/${userId}/family-head`, { headId }, 'No se pudo asignar el responsable');
            await postJson(`${base}/members/${userId}/notification-mode`, { mode }, 'No se pudo cambiar a quién le llegan');
        } else {
            await postJson(`${base}/members/${userId}/notification-mode`, { mode: 'own' }, 'No se pudo cambiar a quién le llegan');
            await postJson(`${base}/members/${userId}/family-head`, { headId: null }, 'No se pudo quitar el responsable');
        }
    }, headId ? 'Avisos asignados' : 'Ahora sus avisos le llegan directo');

    const setGuarantor = (userId: string, guarantorId: string | null) => run(`guarantor:${userId}`, async () => {
        await postJson(`${base}/members/${userId}/guarantor`, { guarantorId }, 'No se pudo guardar el aval');
    }, guarantorId ? 'Aval registrado: se le avisó por WhatsApp' : 'Aval quitado');

    const memberOptions = (exclude: string[]) => members.filter((m) => !m.isSoma && !m.isExtraAccount && !exclude.includes(m.id));

    return (
        <div className="flex flex-col gap-6 text-[#13251A]">
            <div className={`${heroClass} bg-[#1E4D2B] p-5 sm:p-6`}>
                <DotTexture opacity={0.16} />
                <div className="relative flex flex-col gap-4">
                    <div className="flex items-center gap-4">
                        <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#C9A24A] text-[#1E2A12]"><HeartHandshake size={24} /></span>
                        <div>
                            <h1 className="font-display text-2xl font-extrabold text-[#F6F5F0]">Responsables</h1>
                            <p className="text-sm text-[#D9E5DC]">Quién recibe los avisos de quién y quién avala a cada socio nuevo.</p>
                        </div>
                    </div>
                    <dl className="grid grid-cols-3 gap-2">
                        {[
                            ['Hogares', households.length, 'reciben avisos de otros'],
                            ['Avales', guarantees.size, 'responden por alguien'],
                            ['Sin aval', newWithout.length, 'socios nuevos'],
                        ].map(([label, value, hint]) => (
                            <div key={String(label)} className="rounded-2xl bg-white/10 p-3">
                                <dt className="text-xs font-bold uppercase tracking-[0.06em] text-[#D9E5DC]">{label}</dt>
                                <dd className="font-display text-3xl font-extrabold text-[#F6F5F0]">{data ? value : '…'}</dd>
                                <dd className="text-xs text-[#D9E5DC]">{hint}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            </div>

            {failed && <SettingNote tone="lock">No se pudo consultar. Recarga la página.</SettingNote>}

            {suggestions.length > 0 && <section className="flex flex-col gap-3">
                <SectionLabel title="Sugerencias por parentesco" text="Salen de las familias registradas en Miembros. Aplica las que tengan sentido." />
                <SettingPanel className="bg-[#FBF6E8]">
                    <ul className="flex flex-col divide-y divide-[#EFE3C2]">
                        {suggestions.map((s) => {
                            const member = byId.get(s.userId), head = byId.get(s.headId);
                            return (
                                <li key={s.userId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                                    <span className="flex min-w-0 flex-1 items-start gap-3">
                                        <Sparkles size={18} className="mt-0.5 shrink-0 text-[#9A7420]" aria-hidden="true" />
                                        <span className="text-sm">
                                            Los avisos de <b className="capitalize">{shortName(member)}</b> a su {s.role} <b className="capitalize">{shortName(head)}</b>
                                            <span className="block text-[13px] text-[#6B5A2E]">{capitalizeRole(s.reason)}.</span>
                                        </span>
                                    </span>
                                    <span className="flex gap-2">
                                        <button type="button" disabled={busy !== null} onClick={() => void route(s.userId, s.headId, 'head_only')} className={`${primaryButtonClass} flex-1 sm:flex-none`}>Aplicar</button>
                                        <button type="button" onClick={() => setDismissed(new Set([...dismissed, s.userId]))} className="min-h-11 rounded-xl px-4 text-sm font-bold text-[#6B5A2E] hover:bg-[#F3E8C8]">Ahora no</button>
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </SettingPanel>
            </section>}

            <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                    <SectionLabel title="Avisos compartidos" text="Los avisos de pagos de estas personas le llegan a su responsable. Si paga por ellas, SOMA lo reconoce." />
                    <button type="button" disabled={!data} onClick={() => setRouteDraft({ userId: '', headId: '', mode: 'head_only' })}
                        className="flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-[#1E4D2B] ring-1 ring-[#D5DED8] hover:ring-[#1E4D2B]"><BellRing size={16} aria-hidden="true" /> Asignar avisos</button>
                </div>
                {households.length === 0 ? <SettingPanel><p className="text-sm text-[#4B5A50]">Cada socio recibe sus propios avisos.</p></SettingPanel>
                    : <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                        {households.map(({ head, dependents }) => (
                            <SettingPanel key={head.id}>
                                <div className="flex items-center gap-3">
                                    <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#D3E8DA] text-[#174A2D]"><BellRing size={18} /></span>
                                    <div className="min-w-0">
                                        <p className="font-display text-lg font-extrabold capitalize leading-tight">{'outside' in head ? head.name.toLowerCase() : shortName(head)}</p>
                                        <p className="text-xs text-[#4B5A50]">{'outside' in head ? 'No es socio de este grupo' : `Recibe los avisos de ${dependents.length} ${dependents.length === 1 ? 'persona' : 'personas'}`}</p>
                                    </div>
                                </div>
                                <ul className="flex flex-col divide-y divide-[#EEF1EE]">
                                    {dependents.map((d) => {
                                        const relation = d.relatives.find((r) => r.userId === head.id)?.role;
                                        return (
                                            <li key={d.id} className="flex flex-wrap items-center gap-2 py-2">
                                                <span className="min-w-0 flex-1">
                                                    <span className="block text-sm font-bold capitalize">{d.isSoma ? 'SOMA' : shortName(d)}</span>
                                                    {relation && !('outside' in head) && <span className="text-xs text-[#4B5A50]"><span className="capitalize">{head.firstName.toLowerCase()}</span> es su {relation}</span>}
                                                    {d.isSoma && <span className="text-xs text-[#4B5A50]">{d.notificationMode ? NOTIFICATION_MODE_LABEL[d.notificationMode] : ''}</span>}
                                                </span>
                                                {d.isSoma ? <span className="text-xs text-[#4B5A50]">Se cambia en «SOMA como socio»</span>
                                                    : d.isExtraAccount ? <span className="text-xs text-[#4B5A50]">Cuenta adicional: siempre a su dueño</span> : <>
                                                    <select aria-label={`A quién le llegan los avisos de ${shortName(d)}`} value={d.notificationMode || 'own'} disabled={busy !== null}
                                                        onChange={(e) => void route(d.id, head.id, e.target.value as Mode)} className="min-h-11 rounded-xl border border-[#D5DED8] bg-white px-2 text-sm">
                                                        <option value="head_only">Solo al responsable</option>
                                                        <option value="both">A los dos</option>
                                                    </select>
                                                    <button type="button" disabled={busy !== null} onClick={() => void route(d.id, null, 'own')} aria-label={`Quitar responsable de ${shortName(d)}`}
                                                        className="flex h-11 w-11 items-center justify-center rounded-xl text-[#8A968E] hover:bg-rose-50 hover:text-rose-700"><X size={16} /></button>
                                                </>}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </SettingPanel>
                        ))}
                    </div>}
            </section>

            <section className="flex flex-col gap-3">
                <SectionLabel title="Avales" text="Quien invita a alguien al grupo responde por esa persona con su ahorro." />
                {newWithout.length > 0 && <SettingPanel label="Socios nuevos sin aval" className="ring-2 ring-[#C9A24A]/50">
                    <ul className="flex flex-col divide-y divide-[#EEF1EE]">
                        {newWithout.map((m) => (
                            <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
                                <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-bold capitalize">{shortName(m)}</span>
                                    <span className="text-xs text-[#4B5A50]">Primer ciclo{m.age !== null ? ` · ${m.age} años` : ''}</span>
                                </span>
                                <button type="button" disabled={busy !== null || eligible.length === 0} onClick={() => setGuarantorDraft({ userId: m.id, guarantorId: '' })}
                                    className="flex min-h-11 items-center gap-2 rounded-xl bg-[#1E4D2B] px-4 text-sm font-extrabold text-[#F6F5F0] disabled:opacity-50"><UserPlus size={16} aria-hidden="true" /> Elegir aval</button>
                            </li>
                        ))}
                    </ul>
                </SettingPanel>}
                {guarantees.size > 0 ? <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {[...guarantees.entries()].map(([guarantorId, list]) => {
                        const g = byId.get(guarantorId);
                        return (
                            <SettingPanel key={guarantorId}>
                                <div className="flex items-center gap-3">
                                    <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#F5ECD3] text-[#7A5B12]"><ShieldCheck size={18} /></span>
                                    <div className="min-w-0">
                                        <p className="font-display text-lg font-extrabold capitalize leading-tight">{shortName(g)}</p>
                                        <p className="text-xs text-[#4B5A50]">Avala a {list.length} {list.length === 1 ? 'persona' : 'personas'}</p>
                                    </div>
                                </div>
                                <ul className="flex flex-col divide-y divide-[#EEF1EE]">
                                    {list.map((m) => (
                                        <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
                                            <span className="min-w-0 flex-1 text-sm font-bold capitalize">{shortName(m)}
                                                {m.status === 'suspended' && <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-bold normal-case text-rose-700">Suspendido</span>}
                                            </span>
                                            <button type="button" disabled={busy !== null} onClick={() => setGuarantorDraft({ userId: m.id, guarantorId })} className="min-h-11 rounded-xl px-3 text-sm font-bold text-[#1E4D2B] hover:bg-[#EEF4EF]">Cambiar</button>
                                        </li>
                                    ))}
                                </ul>
                            </SettingPanel>
                        );
                    })}
                </div> : newWithout.length === 0 && <SettingPanel><p className="text-sm text-[#4B5A50]">Nadie tiene aval todavía.</p></SettingPanel>}
                <SettingPanel label="Cómo funciona">
                    <EffectRow glyph="1" title="Quién puede avalar" text="Un socio adulto que ya estuvo en un ciclo anterior y está activo." />
                    <EffectRow glyph="$" title="Si el avalado queda mal" text="En su Estado y suspensión aparece «Cobrar al aval»: primero se usa su propio ahorro y lo que falte, del ahorro del aval, hasta donde alcance. Se puede deshacer." bg="#F5ECD3" fg="#7A5B12" />
                    <EffectRow glyph="✉" title="Por WhatsApp" text="El aval recibe un mensaje cuando queda registrado y cuando se usa su ahorro." bg="#D6E1F2" fg="#1B3B6E" />
                </SettingPanel>
            </section>

            {routeDraft && <SettingDialog label="Avisos compartidos" onClose={() => setRouteDraft(null)}>
                <div className="flex flex-col gap-4">
                    <h2 className="font-display text-2xl font-extrabold">¿A quién le llegan sus avisos?</h2>
                    <label className="text-sm font-bold">Los avisos de
                        <select value={routeDraft.userId} onChange={(e) => setRouteDraft({ ...routeDraft, userId: e.target.value })} className={`${fieldClass} capitalize`}>
                            <option value="">Elige a un socio</option>
                            {memberOptions([routeDraft.headId]).map((m) => <option key={m.id} value={m.id}>{shortName(m)}</option>)}
                        </select>
                    </label>
                    <label className="text-sm font-bold">le llegan a
                        <select value={routeDraft.headId} onChange={(e) => setRouteDraft({ ...routeDraft, headId: e.target.value })} className={`${fieldClass} capitalize`}>
                            <option value="">Elige al responsable</option>
                            {memberOptions([routeDraft.userId]).filter((m) => m.hasPhone && m.familyHeadId !== routeDraft.userId).map((m) => {
                                const rel = byId.get(routeDraft.userId)?.relatives.find((r) => r.userId === m.id)?.role;
                                return <option key={m.id} value={m.id}>{shortName(m)}{rel ? ` (${rel})` : ''}</option>;
                            })}
                        </select>
                    </label>
                    <fieldset className="flex flex-wrap gap-2">
                        <legend className="mb-2 text-sm font-bold">¿Y a la persona también?</legend>
                        {(['head_only', 'both'] as const).map((mode) => (
                            <button key={mode} type="button" aria-pressed={routeDraft.mode === mode} onClick={() => setRouteDraft({ ...routeDraft, mode })}
                                className={`min-h-11 rounded-xl px-4 text-sm font-bold ring-1 ${routeDraft.mode === mode ? 'bg-[#1E4D2B] text-[#F6F5F0] ring-[#1E4D2B]' : 'bg-white ring-[#D5DED8]'}`}>
                                {NOTIFICATION_MODE_LABEL[mode]}
                            </button>
                        ))}
                    </fieldset>
                    <SettingNote>Además, cuando el responsable manda un comprobante que no calza solo con lo suyo, SOMA considera los pagos de estas personas.</SettingNote>
                    <button type="button" disabled={!routeDraft.userId || !routeDraft.headId || busy !== null}
                        onClick={() => { const d = routeDraft; void route(d.userId, d.headId, d.mode).then((ok) => { if (ok) setRouteDraft(null); }); }} className={primaryButtonClass}>Guardar</button>
                </div>
            </SettingDialog>}

            {guarantorDraft && <SettingDialog label="Aval" onClose={() => setGuarantorDraft(null)}>
                <GuarantorForm member={byId.get(guarantorDraft.userId)} current={guarantorDraft.guarantorId} eligible={eligible.filter((m) => m.id !== guarantorDraft.userId && m.guarantorId !== guarantorDraft.userId)}
                    busy={busy !== null}
                    onSave={(id) => void setGuarantor(guarantorDraft.userId, id).then((ok) => { if (ok) setGuarantorDraft(null); })} />
            </SettingDialog>}
        </div>
    );
}

function GuarantorForm({ member, current, eligible, busy, onSave }: {
    member?: ResponsibilityMember; current: string; eligible: ResponsibilityMember[]; busy: boolean; onSave: (guarantorId: string | null) => void;
}) {
    const [choice, setChoice] = useState(current);
    const relatives = new Map((member?.relatives ?? []).map((r) => [r.userId, r.role]));
    // Parientes primero: suele avalar alguien de la familia.
    const sorted = [...eligible].sort((a, b) => Number(relatives.has(b.id)) - Number(relatives.has(a.id)) || shortName(a).localeCompare(shortName(b)));
    return (
        <div className="flex flex-col gap-4">
            <h2 className="font-display text-2xl font-extrabold">¿Quién avala a <span className="capitalize">{shortName(member)}</span>?</h2>
            <div role="radiogroup" aria-label="Aval" className="flex max-h-[45dvh] flex-col gap-2 overflow-y-auto">
                {sorted.map((m) => (
                    <button key={m.id} type="button" role="radio" aria-checked={choice === m.id} onClick={() => setChoice(m.id)}
                        className={`flex min-h-12 items-center justify-between gap-2 rounded-xl px-4 text-left text-sm ring-1 ${choice === m.id ? 'bg-[#1E4D2B] text-[#F6F5F0] ring-[#1E4D2B]' : 'bg-white ring-[#D5DED8]'}`}>
                        <span className="font-bold capitalize">{shortName(m)}</span>
                        <span className={`text-xs ${choice === m.id ? 'text-[#D9E5DC]' : 'text-[#4B5A50]'}`}>{relatives.get(m.id) ? capitalizeRole(relatives.get(m.id)) : `Desde ${m.priorCycles[0]}`}</span>
                    </button>
                ))}
                {sorted.length === 0 && <p className="text-sm text-[#4B5A50]">Nadie en el grupo puede avalar todavía.</p>}
            </div>
            <SettingNote>Si <span className="capitalize">{shortName(member) || 'esta persona'}</span> deja deudas que su ahorro no cubre, la diferencia se descuenta del ahorro de su aval. El aval recibe un WhatsApp al quedar registrado.</SettingNote>
            <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!choice || choice === current || busy} onClick={() => onSave(choice)} className={`${primaryButtonClass} flex-1 sm:flex-none`}>Guardar aval</button>
                {current && <button type="button" disabled={busy} onClick={() => onSave(null)} className="min-h-11 rounded-xl px-4 text-sm font-bold text-rose-700 hover:bg-rose-50">Quitar aval</button>}
            </div>
        </div>
    );
}
