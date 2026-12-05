'use client';

import { useMemo, useState } from 'react';
import { Baby, Heart, UserPlus, Users, UsersRound } from 'lucide-react';
import { toast } from 'sonner';
import { SettingDialog, SettingNote, fieldClass, primaryButtonClass } from '@/components/admin/groups/[slug]/config/brand';
import { formatMemberName } from '@/lib/memberName';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { RELATION_TYPES, type Relationship } from '@/lib/families';
import { WIZARD_ACTIONS, parentsOf, partnersOf, planRelatives, type Sexo, type WizardAction, type WizardInput } from '@/lib/familyWizard';
import type { FamilyPerson } from './FamiliesPanel';

const ICONS: Record<WizardAction, typeof Heart> = { partner: Heart, child: Baby, sibling: Users, parent: UsersRound, other: UserPlus };

export interface WizardStart { mainId?: string; action?: WizardAction; otherId?: string; otherType?: string }

const chip = (active: boolean) =>
    `min-h-11 rounded-xl px-4 text-sm font-bold ring-1 transition ${active ? 'bg-[#1E4D2B] text-[#F6F5F0] ring-[#1E4D2B]' : 'bg-white text-[#13251A] ring-[#D5DED8] hover:ring-[#1E4D2B]'}`;

/**
 * «Agregar familiar»: se parte de una persona y se elige qué se le agrega (pareja, hijo,
 * hermano, madre o padre, otro). Un hijo se registra con la pareja con quien lo tuvo y un
 * hermano con los padres que comparten, así el árbol sabe quién es medio hermano de quién.
 */
export default function AddRelativeDialog({ people, relationships, start, onClose, onSaved }: {
    people: FamilyPerson[];
    relationships: Relationship[];
    start: WizardStart;
    onClose: () => void;
    onSaved: () => void | Promise<void>;
}) {
    const [mainId, setMainId] = useState(start.mainId ?? '');
    const [action, setAction] = useState<WizardAction | ''>(start.action ?? '');
    const [otherId, setOtherId] = useState(start.otherId ?? '');
    const [otherType, setOtherType] = useState(start.otherType ?? '');
    const [coParentId, setCoParentId] = useState<string | null | undefined>(undefined);
    const [shared, setShared] = useState<string[] | null>(null);
    const [siblingKind, setSiblingKind] = useState<'full' | 'half'>('full');
    const [partnerRoles, setPartnerRoles] = useState<Record<string, 'parent' | 'step' | 'none'>>({});
    const [sexoPick, setSexoPick] = useState<Record<string, 'F' | 'M'>>({});
    const [saving, setSaving] = useState(false);

    const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
    const sorted = useMemo(() => [...people].sort((a, b) => formatMemberName(a).localeCompare(formatMemberName(b))), [people]);
    const first = (id: string) => (byId.get(id)?.first_name || '').toLowerCase();
    const sexoOf = (id: string): Sexo => sexoPick[id] ?? byId.get(id)?.sexo ?? null;

    const mainPartners = mainId ? partnersOf(mainId, relationships) : [];
    const mainParents = mainId ? parentsOf(mainId, relationships) : [];
    // Pareja con quien lo tuvo: por defecto, la única pareja registrada.
    const coParent = coParentId !== undefined ? coParentId : mainPartners.length === 1 ? mainPartners[0] : null;
    const sharedParents = shared ?? mainParents;
    const otherPartners = action === 'parent' && otherId ? partnersOf(otherId, relationships).filter((p) => p !== mainId && !mainParents.includes(p)) : [];

    const input: WizardInput | null = mainId && action && otherId ? {
        action, mainId, otherId, coParentId: coParent, sharedParentIds: sharedParents, siblingKind, partnerRoles, otherType,
    } : null;
    const plan = input ? planRelatives(input, relationships, sexoOf) : { items: [], missingSexo: [] };
    const ready = !!input && plan.items.length > 0 && plan.missingSexo.length === 0 && (action !== 'other' || !!otherType);

    const save = async () => {
        if (!ready) return;
        setSaving(true);
        try {
            const res = await fetch('/api/admin/families/relationships/batch', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: plan.items }),
            });
            if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), 'No se pudo guardar'));
            toast.success(plan.items.length === 1 ? 'Parentesco guardado' : `${plan.items.length} parentescos guardados`);
            await onSaved();
            onClose();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
        } finally { setSaving(false); }
    };

    const personSelect = (value: string, onChange: (id: string) => void, placeholder: string, exclude: string[]) => (
        <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
            <option value="">{placeholder}</option>
            {sorted.filter((p) => !exclude.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{formatMemberName(p)}</option>)}
        </select>
    );

    return (
        <SettingDialog label="Agregar familiar" onClose={onClose}>
            <div className="flex flex-col gap-4 text-[#13251A]">
                <h2 className="font-display text-2xl font-extrabold">{mainId ? <>Familia de <span className="capitalize">{first(mainId)}</span></> : 'Agregar familiar'}</h2>

                <label className="text-sm font-bold">Persona
                    {personSelect(mainId, (id) => { setMainId(id); setCoParentId(undefined); setShared(null); }, 'Elige desde quién se agrega', [])}
                </label>

                {mainId && <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-bold">¿Qué le agregas?</legend>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {WIZARD_ACTIONS.map(({ id, label }) => {
                            const Icon = ICONS[id];
                            return (
                                <button key={id} type="button" aria-pressed={action === id} onClick={() => { setAction(id); setPartnerRoles({}); }}
                                    className={`${chip(action === id)} flex items-center justify-center gap-2`}>
                                    <Icon size={16} aria-hidden="true" />{label}
                                </button>
                            );
                        })}
                    </div>
                </fieldset>}

                {mainId && action && <label className="text-sm font-bold">{WIZARD_ACTIONS.find((a) => a.id === action)?.who}
                    {personSelect(otherId, (id) => { setOtherId(id); setPartnerRoles({}); }, 'Busca a la persona', [mainId])}
                </label>}

                {action === 'child' && otherId && <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-bold">¿Con quién lo tuvo?</legend>
                    <div className="flex flex-wrap gap-2">
                        {mainPartners.map((p) => <button key={p} type="button" aria-pressed={coParent === p} onClick={() => setCoParentId(p)} className={`${chip(coParent === p)} capitalize`}>{first(p)}</button>)}
                        <button type="button" aria-pressed={coParent === null} onClick={() => setCoParentId(null)} className={chip(coParent === null)}>Con otra persona</button>
                    </div>
                    {coParent === null && <p className="text-xs text-[#4B5A50]">Solo se registra a <span className="capitalize">{first(mainId)}</span>. Si la otra persona está registrada, agrégala antes como su pareja.</p>}
                </fieldset>}

                {action === 'sibling' && otherId && (mainParents.length > 0 ? <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-bold">¿Qué padres comparten?</legend>
                    <div className="flex flex-wrap gap-2">
                        {mainParents.map((p) => {
                            const on = sharedParents.includes(p);
                            return <button key={p} type="button" aria-pressed={on} onClick={() => setShared(on ? sharedParents.filter((x) => x !== p) : [...sharedParents, p])} className={`${chip(on)} capitalize`}>{first(p)}</button>;
                        })}
                    </div>
                    <p className="text-xs text-[#4B5A50]">{sharedParents.length === mainParents.length ? 'De los mismos padres: hermanos.' : sharedParents.length ? 'Solo de uno: medio hermanos.' : 'Sin padres en común marcados.'}</p>
                    {sharedParents.length === 0 && <SiblingKind value={siblingKind} onChange={setSiblingKind} />}
                </fieldset> : <SiblingKind value={siblingKind} onChange={setSiblingKind} />)}

                {action === 'parent' && otherPartners.map((p) => (
                    <fieldset key={p} className="flex flex-col gap-2">
                        <legend className="mb-2 text-sm font-bold"><span className="capitalize">{first(p)}</span>, pareja de <span className="capitalize">{first(otherId)}</span>, es de <span className="capitalize">{first(mainId)}</span>…</legend>
                        <div className="flex flex-wrap gap-2">
                            {([['parent', sexoOf(p) === 'F' ? 'Su madre' : sexoOf(p) === 'M' ? 'Su padre' : 'Su madre o padre'], ['step', sexoOf(p) === 'F' ? 'Su madrastra' : sexoOf(p) === 'M' ? 'Su padrastro' : 'Padrastro o madrastra'], ['none', 'Nada']] as const).map(([value, label]) => {
                                const current = partnerRoles[p] ?? 'none';
                                return <button key={value} type="button" aria-pressed={current === value} onClick={() => setPartnerRoles({ ...partnerRoles, [p]: value })} className={chip(current === value)}>{label}</button>;
                            })}
                        </div>
                    </fieldset>
                ))}

                {action === 'other' && otherId && <label className="text-sm font-bold"><span className="capitalize">{first(mainId)}</span> es…
                    <select value={otherType} onChange={(e) => setOtherType(e.target.value)} className={fieldClass}>
                        <option value="">Elige el parentesco</option>
                        {RELATION_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                </label>}

                {plan.missingSexo.map((id) => (
                    <fieldset key={id} className="flex flex-col gap-2 rounded-2xl bg-[#FBF6E8] p-3">
                        <legend className="sr-only">Sexo de {first(id)}</legend>
                        <p className="text-sm font-bold">Falta el sexo de <span className="capitalize">{first(id)}</span> para nombrar su parentesco:</p>
                        <div className="flex gap-2">
                            {([['F', 'Mujer'], ['M', 'Hombre']] as const).map(([value, label]) => (
                                <button key={value} type="button" aria-pressed={sexoPick[id] === value} onClick={() => setSexoPick({ ...sexoPick, [id]: value })} className={chip(sexoPick[id] === value)}>{label}</button>
                            ))}
                        </div>
                        <p className="text-xs text-[#6B5A2E]">Para guardarlo en su ficha, usa Editar usuario.</p>
                    </fieldset>
                ))}

                {ready && <ul className="flex flex-col gap-1 rounded-2xl bg-[#EEF4EF] p-3 text-sm text-[#1E4D2B]">
                    {plan.items.map((item) => (
                        <li key={`${item.personId}-${item.relativeId}`}><b className="capitalize">{first(item.personId)}</b> es {item.role} de <b className="capitalize">{first(item.relativeId)}</b></li>
                    ))}
                </ul>}

                <SettingNote>Cada persona existe una sola vez: al conectarla, su familia se une al árbol. Si dos personas ya tenían un parentesco, se reemplaza.</SettingNote>
                <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={!ready || saving} onClick={() => void save()} className={`${primaryButtonClass} flex-1 sm:flex-none`}>{saving ? 'Guardando…' : 'Guardar'}</button>
                    <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-4 text-sm font-bold text-[#4B5A50] hover:bg-[#EEF4EF]">Cancelar</button>
                </div>
            </div>
        </SettingDialog>
    );
}

function SiblingKind({ value, onChange }: { value: 'full' | 'half'; onChange: (v: 'full' | 'half') => void }) {
    return (
        <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={value === 'full'} onClick={() => onChange('full')} className={chip(value === 'full')}>De padre y madre</button>
            <button type="button" aria-pressed={value === 'half'} onClick={() => onChange('half')} className={chip(value === 'half')}>Medio hermanos</button>
        </div>
    );
}
