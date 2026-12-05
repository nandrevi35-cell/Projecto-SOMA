'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { HeartHandshake, Pencil, Plus, Sparkles, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import { SettingDialog, SettingNote, fieldClass, primaryButtonClass } from '@/components/admin/groups/[slug]/config/brand';
import { formatMemberName } from '@/lib/memberName';
import { apiErrorMessage } from '@/lib/apiPayloads';
import {
    RELATION_TYPES, capitalizeRole, relationTypeOf, roleForSexo, roleOf,
    type FamiliesResponse, type Relationship,
} from '@/lib/families';
import { derivedHalfSiblings, genderOf, suggestFamilyLinks, type LinkSuggestion, type TreePerson } from '@/lib/familyTree';
import FamilyTree from './FamilyTree';

export interface FamilyPerson {
    id: string;
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    sexo?: 'F' | 'M' | null;
}

type Draft = { personId: string; type: string; relativeId: string; role: string; inverseRole: string };
const emptyDraft: Draft = { personId: '', type: '', relativeId: '', role: '', inverseRole: '' };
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
    const [draft, setDraft] = useState<Draft | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [expanded, setExpanded] = useState(false);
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
    const treePeople = useMemo(() => new Map<string, TreePerson>(people.map((p) => [p.id, { id: p.id, firstName: p.first_name, lastName: p.last_name, sexo: p.sexo ?? null }])), [people]);
    const sortedPeople = useMemo(() => [...people].sort((a, b) => formatMemberName(a).localeCompare(formatMemberName(b))), [people]);
    const relationships = useMemo(() => data?.relationships ?? [], [data]);
    const name = (id: string) => { const p = byId.get(id); return p ? `${p.first_name} ${p.last_name}`.toLowerCase() : 'Persona'; };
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
        if (!window.confirm(`¿Quitar el parentesco entre ${name(rel.userA)} y ${name(rel.userB)}?`)) return;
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

    // Responde una sugerencia: con el sexo conocido se guarda directo; si falta, abre el formulario.
    const answer = (s: LinkSuggestion, step: boolean) => {
        const role = step ? s.stepParentRole : s.parentRole;
        const inverse = step ? s.stepChildRole : s.childRole;
        if (role && inverse) {
            void post({ personId: s.parentId, relativeId: s.childId, role, inverseRole: inverse }, 'Parentesco guardado');
        } else {
            setDraft({ personId: s.parentId, relativeId: s.childId, type: step ? 'step_parent' : 'parent', role: '', inverseRole: '' });
        }
    };

    const type = RELATION_TYPES.find((t) => t.id === draft?.type);
    const autoRole = type && draft ? roleForSexo(type.person, byId.get(draft.personId)?.sexo) : null;
    const autoInverse = type && draft ? roleForSexo(type.relative, byId.get(draft.relativeId)?.sexo) : null;
    const role = autoRole ?? draft?.role ?? '';
    const inverse = autoInverse ?? draft?.inverseRole ?? '';
    const valid = !!draft && !!draft.personId && !!draft.relativeId && draft.personId !== draft.relativeId && !!type && !!role && !!inverse;
    const save = async () => {
        if (!draft || !valid) return;
        if (await post({ personId: draft.personId, relativeId: draft.relativeId, role, inverseRole: inverse }, 'Parentesco guardado')) setDraft(null);
    };

    const families = data?.families ?? [];
    const linked = families.reduce((sum, f) => sum + f.memberIds.length, 0);
    const visible = expanded ? families : families.slice(0, 4);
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
                    <button type="button" disabled={!data} onClick={() => setDraft({ ...emptyDraft })}
                        className="flex min-h-11 items-center gap-2 rounded-xl bg-[#F6F5F0] px-4 text-sm font-extrabold text-[#1E4D2B] transition hover:bg-white disabled:opacity-50">
                        <Plus size={18} aria-hidden="true" /> Agregar parentesco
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

            {visible.map((family) => {
                const half = derivedHalfSiblings(family.memberIds, relationships);
                const others = relationships.filter((r) => family.memberIds.includes(r.userA) && !['parent', 'step_parent', 'partner', 'sibling', 'half_sibling'].includes(r.kind));
                return (
                    <article key={family.id} className={`${panelClass} flex flex-col gap-3 p-4`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <h3 className="font-display text-lg font-extrabold capitalize text-[#13251A]">{family.name}</h3>
                                <span className="flex items-center gap-1 rounded-full bg-[#EEF4EF] px-2.5 py-1 text-xs font-bold text-[#1E4D2B]"><Users size={14} aria-hidden="true" />{family.memberIds.length}</span>
                            </div>
                            <span className="text-xs text-[#4B5A50]">Toca a una persona para ver o editar sus parentescos</span>
                        </div>
                        <FamilyTree memberIds={family.memberIds} relationships={relationships} people={treePeople} onSelect={setSelected} />
                        {(half.length > 0 || others.length > 0) && <ul className="flex flex-col gap-1 text-[13px] text-[#4B5A50]">
                            {half.map((h) => (
                                <li key={`${h.via}-${h.a.join()}-${h.b.join()}`}><span aria-hidden="true" className="mr-1.5 inline-block h-0.5 w-4 bg-[#C9A24A] align-middle" />
                                    {halfSentence(h.a.length <= h.b.length ? h.a : h.b, h.a.length <= h.b.length ? h.b : h.a, h.via, first, (id) => genderOf(id, relationships, treePeople))}
                                </li>
                            ))}
                            {others.map((r) => <li key={r.id}><span className="font-bold capitalize text-[#13251A]">{first(r.userA)}</span> es {r.aRole} de <span className="font-bold capitalize text-[#13251A]">{first(r.userB)}</span></li>)}
                        </ul>}
                    </article>
                );
            })}
            {families.length > 4 && <button type="button" onClick={() => setExpanded((v) => !v)} className="min-h-11 self-start rounded-xl px-4 text-sm font-bold text-[#1E4D2B] hover:bg-[#EEF4EF]">
                {expanded ? 'Ver menos' : `Ver las ${families.length} familias`}
            </button>}
            {families.length > 0 && <p className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-[#4B5A50]">
                <span><span aria-hidden="true" className="mr-1.5 inline-block h-0.5 w-5 bg-[#1E4D2B] align-middle" />Hijos de la pareja</span>
                <span><span aria-hidden="true" className="mr-1.5 inline-block h-0.5 w-5 bg-[#C9A24A] align-middle" />Hijos solo de esa persona</span>
                <span><span aria-hidden="true" className="mr-1.5 inline-block w-5 border-t-2 border-dashed border-[#8A968E] align-middle" />Padrastro, madrastra o hermanos</span>
            </p>}

            {selected && !draft && <SettingDialog label="Parentescos" onClose={() => setSelected(null)}>
                <div className="flex flex-col gap-4 text-[#13251A]">
                    <h2 className="font-display text-2xl font-extrabold capitalize">{name(selected)}</h2>
                    <ul className="flex flex-col divide-y divide-[#EEF1EE] rounded-2xl bg-white px-3">
                        {selectedRels.map((rel) => {
                            const other = rel.userA === selected ? rel.userB : rel.userA;
                            return (
                                <li key={rel.id} className="flex items-center gap-2 py-1.5">
                                    <span className="min-w-0 flex-1 text-sm">Es {roleOf(rel, selected)} de <b className="capitalize">{name(other)}</b></span>
                                    <button type="button" aria-label={`Editar parentesco con ${name(other)}`} onClick={() => setDraft({ personId: selected, relativeId: other, type: relationTypeOf(rel, selected), role: roleOf(rel, selected) ?? '', inverseRole: roleOf(rel, other) ?? '' })}
                                        className="flex h-11 w-11 items-center justify-center rounded-xl text-[#4B5A50] hover:bg-[#EEF4EF]"><Pencil size={16} /></button>
                                    <button type="button" aria-label={`Quitar parentesco con ${name(other)}`} onClick={() => void remove(rel)}
                                        className="flex h-11 w-11 items-center justify-center rounded-xl text-[#8A968E] hover:bg-rose-50 hover:text-rose-700"><Trash2 size={16} /></button>
                                </li>
                            );
                        })}
                    </ul>
                    <button type="button" onClick={() => setDraft({ ...emptyDraft, personId: selected })} className={primaryButtonClass}>Agregar pariente de <span className="capitalize">{first(selected)}</span></button>
                </div>
            </SettingDialog>}

            {draft && data && <SettingDialog label="Parentesco" onClose={() => setDraft(null)}>
                <div className="flex flex-col gap-4 text-[#13251A]">
                    <h2 className="font-display text-2xl font-extrabold">¿Cómo son familia?</h2>
                    <label className="text-sm font-bold">Persona
                        <select value={draft.personId} onChange={(e) => setDraft({ ...draft, personId: e.target.value, role: '' })} className={fieldClass}>
                            <option value="">Elige a una persona</option>
                            {sortedPeople.map((p) => <option key={p.id} value={p.id}>{formatMemberName(p)}</option>)}
                        </select>
                    </label>
                    <label className="text-sm font-bold">es
                        <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value, role: '', inverseRole: '' })} className={fieldClass}>
                            <option value="">Elige el parentesco</option>
                            {RELATION_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                        </select>
                    </label>
                    <label className="text-sm font-bold">de
                        <select value={draft.relativeId} onChange={(e) => setDraft({ ...draft, relativeId: e.target.value, inverseRole: '' })} className={fieldClass}>
                            <option value="">Elige a la otra persona</option>
                            {sortedPeople.filter((p) => p.id !== draft.personId).map((p) => <option key={p.id} value={p.id}>{formatMemberName(p)}</option>)}
                        </select>
                    </label>
                    {type && draft.personId && !autoRole && <RolePick label={<>Falta el sexo de <span className="capitalize">{first(draft.personId)}</span>: es</>} options={type.person} value={draft.role} onPick={(r) => setDraft({ ...draft, role: r })} />}
                    {type && draft.relativeId && !autoInverse && <RolePick label={<>Falta el sexo de <span className="capitalize">{first(draft.relativeId)}</span>: es su</>} options={type.relative} value={draft.inverseRole} onPick={(r) => setDraft({ ...draft, inverseRole: r })} />}
                    {valid && <p className="rounded-2xl bg-[#EEF4EF] p-3 text-sm text-[#1E4D2B]">
                        <b className="capitalize">{first(draft.personId)}</b> es {role} de <b className="capitalize">{first(draft.relativeId)}</b>, y <b className="capitalize">{first(draft.relativeId)}</b> es su {inverse}.
                    </p>}
                    <SettingNote>El rol («madre» o «padre») sale del sexo registrado de cada persona; se corrige en Editar usuario. Un parentesco por pareja de personas: si ya existía, se reemplaza.</SettingNote>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={!valid || saving} onClick={() => void save()} className={`${primaryButtonClass} flex-1 sm:flex-none`}>{saving ? 'Guardando…' : 'Guardar parentesco'}</button>
                        <button type="button" onClick={() => setDraft(null)} className="min-h-11 rounded-xl px-4 text-sm font-bold text-[#4B5A50] hover:bg-[#EEF4EF]">Cancelar</button>
                    </div>
                </div>
            </SettingDialog>}
        </section>
    );
}

const cap = (name: string) => name.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
const list = (names: string[]) => names.length <= 1 ? names.map(cap).join('') : `${names.slice(0, -1).map(cap).join(', ')} y ${cap(names[names.length - 1])}`;

/** «Luis es medio hermano de Jeniffer, Jonathan y Nixon, por parte de Edith.» */
function halfSentence(few: string[], many: string[], via: string, first: (id: string) => string, gender: (id: string) => 'f' | 'm' | null) {
    const one = few.length === 1 ? gender(few[0]) : null;
    const label = few.length > 1 ? 'son medio hermanos' : one === 'f' ? 'es media hermana' : one === 'm' ? 'es medio hermano' : 'es medio hermano o media hermana';
    return <>{list(few.map(first))} {label} de {list(many.map(first))}, por parte de {cap(first(via))} (según lo registrado).</>;
}

function RolePick({ label, options, value, onPick }: { label: React.ReactNode; options: [string, string]; value: string; onPick: (role: string) => void }) {
    return (
        <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold">{label}</legend>
            <div className="flex flex-wrap gap-2">
                {[...new Set(options)].map((r) => (
                    <button key={r} type="button" aria-pressed={value === r} onClick={() => onPick(r)}
                        className={`min-h-11 rounded-xl px-4 text-sm font-bold ring-1 transition ${value === r ? 'bg-[#1E4D2B] text-[#F6F5F0] ring-[#1E4D2B]' : 'bg-white text-[#13251A] ring-[#D5DED8] hover:ring-[#1E4D2B]'}`}>
                        {capitalizeRole(r)}
                    </button>
                ))}
            </div>
        </fieldset>
    );
}
