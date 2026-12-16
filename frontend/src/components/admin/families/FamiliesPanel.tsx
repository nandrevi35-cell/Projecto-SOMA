'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Baby, ChevronDown, Heart, HeartHandshake, Pencil, Plus, Sparkles, Trash2, Users, UsersRound } from 'lucide-react';
import { toast } from 'sonner';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import { SettingDialog, primaryButtonClass } from '@/components/admin/groups/[slug]/config/brand';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { relationTypeOf, roleOf, type FamiliesResponse, type Relationship } from '@/lib/families';
import { derivedHalfSiblings, derivedStepSiblings, genderOf, suggestFamilyLinks, type LinkSuggestion, type TreePerson } from '@/lib/familyTree';
import type { WizardAction } from '@/lib/familyWizard';
import FamilyTree from './FamilyTree';
import AddRelativeDialog, { type WizardStart } from './AddRelativeDialog';
import { formatMemberName } from '@/lib/memberName';
import { somaConfirm } from '@/components/ui/SomaDialog';

export interface FamilyPerson {
    id: string;
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    sexo?: 'F' | 'M' | null;
}

const DISMISSED_KEY = 'soma-family-suggestions-dismissed';

function readDismissed(): Set<string> {
    try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]') as string[]); } catch { return new Set(); }
}

/**
 * Familias en el panel de Miembros (fuera de los grupos), dibujadas como árbol. Dentro de cada
 * grupo, la pestaña Responsables usa estos parentescos para sugerir avisos y avales
 * (docs/familias-y-avales.md).
 */
export default function FamiliesPanel({ people }: { people: FamilyPerson[] }) {
    const [data, setData] = useState<FamiliesResponse | null>(null);
    const [failed, setFailed] = useState(false);
    const [wizard, setWizard] = useState<WizardStart | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    // Cerradas por defecto: solo el nombre; se abren al tocarlas.
    const [openIds, setOpenIds] = useState<Set<string>>(new Set());
    const toggle = (id: string) => setOpenIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
    const [dismissed, setDismissed] = useState<Set<string>>(new Set());
    useEffect(() => { setDismissed(readDismissed()); }, []);

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/families', { cache: 'no-store' });
            if (!res.ok) throw new Error();
            setData(await res.json() as FamiliesResponse);
            setFailed(false);
        } catch { setFailed(true); }
    }, []);
    useEffect(() => { void load(); }, [load]);

    const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
    const treePeople = useMemo(() => new Map<string, TreePerson>(people.map((p) => [p.id, { id: p.id, firstName: p.first_name, lastName: p.last_name, fullName: formatMemberName(p), sexo: p.sexo ?? null }])), [people]);
    const relationships = useMemo(() => data?.relationships ?? [], [data]);
    const name = (id: string) => { const p = byId.get(id); return p ? formatMemberName(p).toLowerCase() : 'Persona'; };
    const first = (id: string) => (byId.get(id)?.first_name || '').toLowerCase();
    const suggestions = useMemo(() => suggestFamilyLinks(relationships, treePeople).filter((s) => !dismissed.has(s.id)), [relationships, treePeople, dismissed]);

    const post = async (body: { personId: string; relativeId: string; role: string; inverseRole: string }, ok: string) => {
        setSaving(true);
        try {
            const res = await fetch('/api/admin/families/relationships', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            });
            if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), 'No se pudo guardar el parentesco'));
            toast.success(ok);
            await load();
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
            return false;
        } finally { setSaving(false); }
    };

    const remove = async (rel: Relationship) => {
        if (!(await somaConfirm({ title: '¿Quitar el parentesco?', message: `Entre ${name(rel.userA)} y ${name(rel.userB)}.`, confirmText: 'Sí, quitarlo', danger: true }))) return;
        const res = await fetch(`/api/admin/families/relationships/${rel.id}`, { method: 'DELETE' });
        if (!res.ok) { toast.error(apiErrorMessage(await res.json().catch(() => null), 'No se pudo quitar')); return; }
        toast.success('Parentesco quitado');
        await load();
    };

    const dismiss = (id: string) => {
        const next = new Set([...dismissed, id]);
        setDismissed(next);
        try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next])); } catch { /* sin almacenamiento: solo por ahora */ }
    };

    // Responde una sugerencia: con el sexo conocido se guarda directo; si falta, abre el asistente.
    const answer = (s: LinkSuggestion, step: boolean) => {
        const role = step ? s.stepParentRole : s.parentRole;
        const inverse = step ? s.stepChildRole : s.childRole;
        if (role && inverse) {
            void post({ personId: s.parentId, relativeId: s.childId, role, inverseRole: inverse }, 'Parentesco guardado');
        } else {
            setWizard({ mainId: s.parentId, otherId: s.childId, action: 'other', otherType: step ? 'step_parent' : 'parent' });
        }
    };
    const openWizard = (start: WizardStart) => { setSelected(null); setWizard(start); };

    const families = data?.families ?? [];
    const linked = families.reduce((sum, f) => sum + f.memberIds.length, 0);
    const selectedRels = selected ? relationships.filter((r) => r.userA === selected || r.userB === selected) : [];

    return (
        <section aria-labelledby="families-title" className="mb-4 flex flex-col gap-3 sm:mb-8">
            <div className={`${heroClass} bg-[#1E4D2B] p-5`}>
                <DotTexture opacity={0.16} />
                <div className="relative flex flex-wrap items-center gap-4">
                    <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#C9A24A] text-[#1E2A12]"><HeartHandshake size={24} /></span>
                    <div className="min-w-[10rem] flex-1">
                        <h2 id="families-title" className="font-display text-xl font-extrabold text-[#F6F5F0]">Familias</h2>
                        <p className="text-sm text-[#D9E5DC]">
                            {!data ? (failed ? 'No se pudieron consultar' : 'Consultando…') : families.length === 0 ? 'Todavía no hay parentescos registrados'
                                : `${families.length} ${families.length === 1 ? 'familia' : 'familias'} · ${linked} personas con parientes`}
                        </p>
                    </div>
                    <button type="button" disabled={!data} onClick={() => openWizard({})}
                        className="flex min-h-11 items-center gap-2 rounded-xl bg-[#F6F5F0] px-4 text-sm font-extrabold text-[#1E4D2B] transition hover:bg-white disabled:opacity-50">
                        <Plus size={18} aria-hidden="true" /> Agregar familiar
                    </button>
                </div>
            </div>

            {suggestions.length > 0 && <div className={`${panelClass} flex flex-col gap-2 bg-[#FBF6E8] p-4`}>
                <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.06em] text-[#6B5A2E]"><Sparkles size={16} aria-hidden="true" /> Por confirmar</p>
                <ul className="flex flex-col divide-y divide-[#EFE3C2]">
                    {suggestions.slice(0, 6).map((s) => (
                        <li key={s.id} className="flex flex-col gap-2 py-2.5 lg:flex-row lg:items-center">
                            <span className="min-w-0 flex-1 text-sm text-[#13251A]">
                                ¿<b className="capitalize">{first(s.parentId)}</b> también es {s.parentRole ?? 'madre o padre'} de <b className="capitalize">{first(s.childId)}</b>?
                                <span className="block text-[13px] text-[#6B5A2E]">{s.reason}.</span>
                            </span>
                            <span className="flex flex-wrap gap-2">
                                <button type="button" disabled={saving} onClick={() => answer(s, false)} className={`${primaryButtonClass} px-4`}>Sí{s.parentRole ? `, es su ${s.parentRole}` : ''}</button>
                                <button type="button" disabled={saving} onClick={() => answer(s, true)} className="min-h-11 rounded-xl bg-white px-4 text-sm font-bold text-[#13251A] ring-1 ring-[#E3D3A6]">{s.stepParentRole ? `Es su ${s.stepParentRole}` : 'Padrastro o madrastra'}</button>
                                <button type="button" onClick={() => dismiss(s.id)} className="min-h-11 rounded-xl px-3 text-sm font-bold text-[#6B5A2E] hover:bg-[#F3E8C8]">No</button>
                            </span>
                        </li>
                    ))}
                </ul>
            </div>}

            {families.length > 0 && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {families.map((family) => {
                const open = openIds.has(family.id);
                const names = family.memberIds.map(first).filter(Boolean);
                if (!open) return (
                    <button key={family.id} type="button" aria-expanded={false} onClick={() => toggle(family.id)}
                        className={`${panelClass} flex min-h-16 items-center gap-3 p-4 text-left transition hover:ring-2 hover:ring-[#1E4D2B]/25`}>
                        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF4EF] text-[#1E4D2B]"><Users size={18} /></span>
                        <span className="min-w-0 flex-1">
                            <span className="block truncate font-display text-base font-extrabold capitalize text-[#13251A]">{family.name}</span>
                            <span className="block truncate text-xs text-[#4B5A50]">{family.memberIds.length} personas · {names.slice(0, 4).map(cap).join(', ')}{names.length > 4 ? '…' : ''}</span>
                        </span>
                        <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-[#4B5A50]" />
                    </button>
                );
                const half = derivedHalfSiblings(family.memberIds, relationships);
                const stepSiblings = derivedStepSiblings(family.memberIds, relationships);
                const others = relationships.filter((r) => family.memberIds.includes(r.userA) && !['parent', 'step_parent', 'partner', 'sibling', 'half_sibling'].includes(r.kind));
                return (
                    <article key={family.id} className={`${panelClass} col-span-full flex flex-col gap-3 p-4`}>
                        <button type="button" aria-expanded={true} onClick={() => toggle(family.id)} className="-m-1 flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-xl p-1 text-left hover:bg-[#F6F7F4]">
                            <span className="flex items-center gap-2">
                                <span className="font-display text-lg font-extrabold capitalize text-[#13251A]">{family.name}</span>
                                <span className="flex items-center gap-1 rounded-full bg-[#EEF4EF] px-2.5 py-1 text-xs font-bold text-[#1E4D2B]"><Users size={14} aria-hidden="true" />{family.memberIds.length}</span>
                            </span>
                            <span className="flex items-center gap-1 text-xs text-[#4B5A50]">Toca a una persona para ver o editar sus parentescos <ChevronDown size={18} aria-hidden="true" className="rotate-180" /></span>
                        </button>
                        <FamilyTree memberIds={family.memberIds} relationships={relationships} people={treePeople} onSelect={setSelected} />
                        {(half.length > 0 || stepSiblings.length > 0 || others.length > 0) && <ul className="flex flex-col gap-1 text-[13px] text-[#4B5A50]">
                            {half.map((h) => (
                                <li key={`${h.via}-${h.a.join()}-${h.b.join()}`}><span aria-hidden="true" className="mr-1.5 inline-block h-0.5 w-4 bg-[#C9A24A] align-middle" />
                                    {halfSentence(h.a.length <= h.b.length ? h.a : h.b, h.a.length <= h.b.length ? h.b : h.a, h.via, first, (id) => genderOf(id, relationships, treePeople))}
                                </li>
                            ))}
                            {stepSiblings.map((h) => (
                                <li key={`step-${h.viaA}-${h.viaB}`}><span aria-hidden="true" className="mr-1.5 inline-block w-4 border-t-2 border-dashed border-[#8A968E] align-middle" />
                                    {list(h.a.map(first))} y {list(h.b.map(first))} son hermanastros: hijos de {cap(first(h.viaA))} y de {cap(first(h.viaB))}, que son pareja.
                                </li>
                            ))}
                            {others.map((r) => <li key={r.id}><span className="font-bold capitalize text-[#13251A]">{first(r.userA)}</span> es {r.aRole} de <span className="font-bold capitalize text-[#13251A]">{first(r.userB)}</span></li>)}
                        </ul>}
                    </article>
                );
            })}
            </div>}
            {openIds.size > 0 && <p className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-[#4B5A50]">
                <span><span aria-hidden="true" className="mr-1.5 inline-block h-0.5 w-5 bg-[#1E4D2B] align-middle" />Hijos de la pareja</span>
                <span><span aria-hidden="true" className="mr-1.5 inline-block h-0.5 w-5 bg-[#C9A24A] align-middle" />Hijos solo de esa persona</span>
                <span><span aria-hidden="true" className="mr-1.5 inline-block w-5 border-t-2 border-dashed border-[#8A968E] align-middle" />Padrastro, madrastra o hermanos</span>
            </p>}

            {selected && !wizard && <SettingDialog label="Parentescos" onClose={() => setSelected(null)}>
                <div className="flex flex-col gap-4 text-[#13251A]">
                    <h2 className="font-display text-2xl font-extrabold capitalize">{name(selected)}</h2>
                    <ul className="flex flex-col divide-y divide-[#EEF1EE] rounded-2xl bg-white px-3">
                        {selectedRels.map((rel) => {
                            const other = rel.userA === selected ? rel.userB : rel.userA;
                            return (
                                <li key={rel.id} className="flex items-center gap-2 py-1.5">
                                    <span className="min-w-0 flex-1 text-sm">Es {roleOf(rel, selected)} de <b className="capitalize">{name(other)}</b></span>
                                    <button type="button" aria-label={`Editar parentesco con ${name(other)}`} onClick={() => openWizard({ mainId: selected, otherId: other, action: 'other', otherType: relationTypeOf(rel, selected) })}
                                        className="flex h-11 w-11 items-center justify-center rounded-xl text-[#4B5A50] hover:bg-[#EEF4EF]"><Pencil size={16} /></button>
                                    <button type="button" aria-label={`Quitar parentesco con ${name(other)}`} onClick={() => void remove(rel)}
                                        className="flex h-11 w-11 items-center justify-center rounded-xl text-[#8A968E] hover:bg-rose-50 hover:text-rose-700"><Trash2 size={16} /></button>
                                </li>
                            );
                        })}
                    </ul>
                    <div className="flex flex-col gap-2">
                        <p className="text-sm font-bold">Agregar a la familia de <span className="capitalize">{first(selected)}</span></p>
                        <div className="grid grid-cols-2 gap-2">
                            {QUICK.map(({ action, label, Icon }) => (
                                <button key={action} type="button" onClick={() => openWizard({ mainId: selected, action })}
                                    className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-3 text-sm font-bold text-[#1E4D2B] ring-1 ring-[#D5DED8] hover:ring-[#1E4D2B]"><Icon size={16} aria-hidden="true" />{label}</button>
                            ))}
                        </div>
                    </div>
                </div>
            </SettingDialog>}

            {wizard && data && <AddRelativeDialog people={people} relationships={relationships} start={wizard} onClose={() => setWizard(null)} onSaved={load} />}
        </section>
    );
}

const QUICK: Array<{ action: WizardAction; label: string; Icon: typeof Heart }> = [
    { action: 'partner', label: 'Pareja', Icon: Heart },
    { action: 'child', label: 'Hijo o hija', Icon: Baby },
    { action: 'sibling', label: 'Hermano o hermana', Icon: Users },
    { action: 'parent', label: 'Madre o padre', Icon: UsersRound },
];

const cap = (name: string) => name.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
const list = (names: string[]) => names.length <= 1 ? names.map(cap).join('') : `${names.slice(0, -1).map(cap).join(', ')} y ${cap(names[names.length - 1])}`;

/** «Luis es medio hermano de Jeniffer, Jonathan y Nixon, por parte de Edith.» */
function halfSentence(few: string[], many: string[], via: string, first: (id: string) => string, gender: (id: string) => 'f' | 'm' | null) {
    const one = few.length === 1 ? gender(few[0]) : null;
    const label = few.length > 1 ? 'son medio hermanos' : one === 'f' ? 'es media hermana' : one === 'm' ? 'es medio hermano' : 'es medio hermano o media hermana';
    return <>{list(few.map(first))} {label} de {list(many.map(first))}, por parte de {cap(first(via))} (según lo registrado).</>;
}
