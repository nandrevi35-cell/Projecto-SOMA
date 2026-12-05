'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { HeartHandshake, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import { SettingDialog, SettingNote, fieldClass, primaryButtonClass } from '@/components/admin/groups/[slug]/config/brand';
import { formatMemberName } from '@/lib/memberName';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { allRoles, capitalizeRole, inverseRoles, roleOf, type FamiliesResponse, type Relationship } from '@/lib/families';

export interface FamilyPerson {
    id: string;
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
}

type Draft = { personId: string; role: string; relativeId: string; inverseRole: string };
const emptyDraft: Draft = { personId: '', role: '', relativeId: '', inverseRole: '' };

/**
 * Familias en el panel de Miembros (fuera de los grupos): cada familia con sus parentescos.
 * Dentro de cada grupo, la pestaña Responsables usa estos parentescos para sugerir a quién le
 * llegan los avisos de quién (docs/familias-y-avales.md).
 */
export default function FamiliesPanel({ people }: { people: FamilyPerson[] }) {
    const [data, setData] = useState<FamiliesResponse | null>(null);
    const [failed, setFailed] = useState(false);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [saving, setSaving] = useState(false);
    const [expanded, setExpanded] = useState(false);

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
    const sortedPeople = useMemo(() => [...people].sort((a, b) => formatMemberName(a).localeCompare(formatMemberName(b))), [people]);
    const name = (id: string) => { const p = byId.get(id); return p ? `${p.first_name} ${p.last_name}`.toLowerCase() : 'Persona'; };
    const roles = useMemo(() => data ? allRoles(data.kinds) : [], [data]);
    const inverse = useMemo(() => data && draft?.role ? inverseRoles(data.kinds, draft.role) : [], [data, draft?.role]);

    const save = async () => {
        if (!draft) return;
        setSaving(true);
        try {
            const res = await fetch('/api/admin/families/relationships', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft),
            });
            if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), 'No se pudo guardar el parentesco'));
            toast.success('Parentesco guardado');
            setDraft(null);
            await load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
        } finally { setSaving(false); }
    };

    const remove = async (rel: Relationship) => {
        if (!window.confirm(`¿Quitar el parentesco entre ${name(rel.userA)} y ${name(rel.userB)}?`)) return;
        const res = await fetch(`/api/admin/families/relationships/${rel.id}`, { method: 'DELETE' });
        if (!res.ok) { toast.error(apiErrorMessage(await res.json().catch(() => null), 'No se pudo quitar')); return; }
        toast.success('Parentesco quitado');
        await load();
    };

    const edit = (rel: Relationship) => setDraft({ personId: rel.userA, role: rel.aRole, relativeId: rel.userB, inverseRole: rel.bRole });

    const families = data?.families ?? [];
    const linked = families.reduce((sum, f) => sum + f.memberIds.length, 0);
    const visible = expanded ? families : families.slice(0, 6);
    const valid = !!draft && !!draft.personId && !!draft.relativeId && draft.personId !== draft.relativeId && !!draft.role && inverse.includes(draft.inverseRole);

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

            {families.length > 0 && <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {visible.map((family) => {
                    const rels = (data?.relationships ?? []).filter((r) => family.memberIds.includes(r.userA));
                    return (
                        <article key={family.id} className={`${panelClass} flex flex-col gap-3 p-4`}>
                            <div className="flex items-center justify-between gap-2">
                                <h3 className="font-display text-lg font-extrabold capitalize text-[#13251A]">{family.name}</h3>
                                <span className="flex items-center gap-1 rounded-full bg-[#EEF4EF] px-2.5 py-1 text-xs font-bold text-[#1E4D2B]"><Users size={14} aria-hidden="true" />{family.memberIds.length}</span>
                            </div>
                            <ul className="flex flex-col divide-y divide-[#EEF1EE]">
                                {rels.map((rel) => (
                                    <li key={rel.id} className="flex items-center gap-2 py-1.5">
                                        <button type="button" onClick={() => edit(rel)} className="min-h-11 min-w-0 flex-1 text-left text-sm text-[#13251A] hover:text-[#1E4D2B]">
                                            <span className="font-bold capitalize">{name(rel.userA)}</span>
                                            <span className="text-[#4B5A50]"> es {roleOf(rel, rel.userA)} de </span>
                                            <span className="font-bold capitalize">{name(rel.userB)}</span>
                                        </button>
                                        <button type="button" onClick={() => void remove(rel)} aria-label={`Quitar parentesco entre ${name(rel.userA)} y ${name(rel.userB)}`}
                                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#8A968E] hover:bg-rose-50 hover:text-rose-700"><Trash2 size={16} /></button>
                                    </li>
                                ))}
                            </ul>
                        </article>
                    );
                })}
            </div>}
            {families.length > 6 && <button type="button" onClick={() => setExpanded((v) => !v)} className="min-h-11 self-start rounded-xl px-4 text-sm font-bold text-[#1E4D2B] hover:bg-[#EEF4EF]">
                {expanded ? 'Ver menos' : `Ver las ${families.length} familias`}
            </button>}

            {draft && data && <SettingDialog label="Parentesco" onClose={() => setDraft(null)}>
                <div className="flex flex-col gap-4 text-[#13251A]">
                    <h2 className="font-display text-2xl font-extrabold">¿Cómo son familia?</h2>
                    <label className="text-sm font-bold">Persona
                        <select value={draft.personId} onChange={(e) => setDraft({ ...draft, personId: e.target.value })} className={`${fieldClass} capitalize`}>
                            <option value="">Elige a una persona</option>
                            {sortedPeople.map((p) => <option key={p.id} value={p.id}>{formatMemberName(p).toLowerCase()}</option>)}
                        </select>
                    </label>
                    <label className="text-sm font-bold">es
                        <select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value, inverseRole: '' })} className={fieldClass}>
                            <option value="">Elige el parentesco</option>
                            {roles.map((r) => <option key={r} value={r}>{capitalizeRole(r)}</option>)}
                        </select>
                    </label>
                    <label className="text-sm font-bold">de
                        <select value={draft.relativeId} onChange={(e) => setDraft({ ...draft, relativeId: e.target.value })} className={`${fieldClass} capitalize`}>
                            <option value="">Elige a la otra persona</option>
                            {sortedPeople.filter((p) => p.id !== draft.personId).map((p) => <option key={p.id} value={p.id}>{formatMemberName(p).toLowerCase()}</option>)}
                        </select>
                    </label>
                    {draft.role && <fieldset className="flex flex-col gap-2">
                        <legend className="text-sm font-bold">y {draft.relativeId ? <span className="capitalize">{name(draft.relativeId)}</span> : 'la otra persona'} es su</legend>
                        <div className="flex flex-wrap gap-2">
                            {inverse.map((r) => (
                                <button key={r} type="button" aria-pressed={draft.inverseRole === r} onClick={() => setDraft({ ...draft, inverseRole: r })}
                                    className={`min-h-11 rounded-xl px-4 text-sm font-bold ring-1 transition ${draft.inverseRole === r ? 'bg-[#1E4D2B] text-[#F6F5F0] ring-[#1E4D2B]' : 'bg-white text-[#13251A] ring-[#D5DED8] hover:ring-[#1E4D2B]'}`}>
                                    {capitalizeRole(r)}
                                </button>
                            ))}
                        </div>
                    </fieldset>}
                    <SettingNote>Un parentesco por pareja de personas: si ya existía, se corrige. En cada grupo, la pestaña Responsables lo usa para sugerir a quién le llegan los avisos.</SettingNote>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={!valid || saving} onClick={() => void save()} className={`${primaryButtonClass} flex-1 sm:flex-none`}>{saving ? 'Guardando…' : 'Guardar parentesco'}</button>
                        <button type="button" onClick={() => setDraft(null)} className="min-h-11 rounded-xl px-4 text-sm font-bold text-[#4B5A50] hover:bg-[#EEF4EF]">Cancelar</button>
                    </div>
                </div>
            </SettingDialog>}
        </section>
    );
}
