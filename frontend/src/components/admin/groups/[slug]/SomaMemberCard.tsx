'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Bell, Check, Loader2, Receipt, Search, UserRoundCog, X } from 'lucide-react';
import Image from 'next/image';
import { toast } from 'sonner';
import type { Member } from '@/app/admin/groups/[slug]/types';
import { apiErrorMessage, somaMemberPayload } from '@/lib/apiPayloads';
import { formatMemberName } from '@/lib/memberName';

interface Person {
    id: string;
    first_name: string;
    middle_name?: string | null;
    last_name: string;
    second_last_name?: string | null;
    cedula: string;
    telefono?: string | null;
    is_active?: boolean;
}

const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * SOMA como socio ahorrador del grupo (docs/soma-socio.md). Sin SOMA, una invitación a
 * sumarlo; con SOMA, quién es su responsable (recibe sus avisos y paga por él) y qué paga.
 */
export default function SomaMemberCard({ groupId, members, onChanged }: {
    groupId: string;
    members: Member[];
    onChanged: () => void;
}) {
    const soma = members.find((m) => m.is_soma);
    const [picking, setPicking] = useState(false);

    if (!soma) {
        return (
            <>
                <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-dashed border-[#C9A24A]/60 bg-[#FBF7EC] p-4 sm:flex-row sm:items-center">
                    <Image src="/brand/soma-iso.svg" alt="" width={40} height={40} className="h-10 w-10 shrink-0" />
                    <p className="min-w-0 flex-1 text-sm text-[#13251A]">
                        <b className="font-display">¿SOMA ahorra en este grupo?</b> Súmalo como socio y elige quién recibe sus avisos y paga por él.
                    </p>
                    <button type="button" onClick={() => setPicking(true)} className="min-h-11 rounded-xl bg-[#1E4D2B] px-4 text-sm font-black text-[#F6F5F0] transition hover:bg-[#163a20] active:scale-95">
                        Sumar a SOMA
                    </button>
                </div>
                {picking && <ResponsiblePicker groupId={groupId} currentId={null} onClose={() => setPicking(false)} onDone={onChanged} />}
            </>
        );
    }

    const responsible = soma.family_head_name?.trim() || 'Sin responsable';
    return (
        <>
            <section aria-label="SOMA como socio" className="relative mb-4 overflow-hidden rounded-3xl bg-[#1E4D2B] p-5 text-[#F6F5F0] sm:p-6">
                <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#C9A24A]/20 blur-2xl" aria-hidden="true" />
                <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center">
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold uppercase tracking-widest text-[#C9A24A]">Socio ahorrador</p>
                        <h2 className="font-display text-xl font-extrabold">SOMA ahorra con el grupo</h2>
                        <p className="mt-1 text-sm text-[#D9E5DC]">Paga cuota y agasajo (sin gestión), puede tener préstamos y en el cierre recibe como un socio más.</p>
                    </div>

                    {/* Quién recibe qué: los avisos de SOMA van al responsable; sus comprobantes cuentan como pagos de SOMA. */}
                    <div className="flex items-center gap-2 sm:gap-3" aria-label={`Responsable de SOMA: ${responsible}`}>
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#F6F5F0]">
                            <Image src="/brand/soma-iso.svg" alt="SOMA" width={36} height={36} className="h-9 w-9" />
                        </div>
                        <div className="flex flex-col items-center gap-1 text-[#C9A24A]" aria-hidden="true">
                            <span className="flex items-center gap-1 text-[11px] font-bold"><Bell className="h-3.5 w-3.5" /> avisos <ArrowRight className="h-3.5 w-3.5" /></span>
                            <span className="flex items-center gap-1 text-[11px] font-bold"><ArrowRight className="h-3.5 w-3.5 rotate-180" /> pagos <Receipt className="h-3.5 w-3.5" /></span>
                        </div>
                        <div className="min-w-0 rounded-2xl bg-white/10 px-4 py-2.5 ring-1 ring-white/15">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#C9A24A]">Responsable</p>
                            <p className="truncate font-bold capitalize">{responsible.toLowerCase()}</p>
                            <p className="text-xs text-[#D9E5DC]">{soma.family_head_phone || 'Sin WhatsApp'}</p>
                        </div>
                    </div>

                    <button type="button" onClick={() => setPicking(true)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#C9A24A] px-4 text-sm font-black text-[#13251A] transition hover:bg-[#d8b45f] active:scale-95">
                        <UserRoundCog className="h-4 w-4" aria-hidden="true" /> Cambiar responsable
                    </button>
                </div>
            </section>
            {picking && <ResponsiblePicker groupId={groupId} currentId={soma.family_head_id ?? null} onClose={() => setPicking(false)} onDone={onChanged} />}
        </>
    );
}

function ResponsiblePicker({ groupId, currentId, onClose, onDone }: {
    groupId: string;
    currentId: string | null;
    onClose: () => void;
    onDone: () => void;
}) {
    const [people, setPeople] = useState<Person[] | null>(null);
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<string | null>(currentId);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let alive = true;
        fetch('/api/admin/users', { cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : []))
            .then((rows: Person[]) => { if (alive) setPeople(rows.filter((p) => p.is_active)); })
            .catch(() => { if (alive) setPeople([]); });
        return () => { alive = false; };
    }, []);

    const visible = useMemo(() => {
        const q = normalize(search.trim());
        return (people ?? []).filter((p) => normalize(`${formatMemberName(p)} ${p.cedula} ${p.telefono || ''}`).includes(q)).slice(0, 60);
    }, [people, search]);
    const chosen = people?.find((p) => p.id === selected);
    const canSave = !!chosen && !!(chosen.telefono || '').trim() && selected !== currentId && !busy;

    async function save() {
        if (!canSave || !chosen) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/soma-member`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(somaMemberPayload({ responsibleId: chosen.id })),
            });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo guardar'));
            toast.success(currentId ? 'Responsable de SOMA actualizado' : 'SOMA ya es socio del grupo');
            onDone();
            onClose();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="soma-picker-title">
            <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
                <header className="flex items-start gap-3 border-b border-slate-100 p-5">
                    <div className="min-w-0 flex-1">
                        <h2 id="soma-picker-title" className="font-display text-lg font-extrabold text-[#13251A]">{currentId ? 'Cambiar responsable de SOMA' : 'Sumar a SOMA como socio'}</h2>
                        <p className="text-sm text-slate-500">Recibe por WhatsApp los valores pendientes de SOMA y sus comprobantes se registran como pagos de SOMA. Puede ser cualquier persona registrada, aunque no sea de este grupo.</p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
                </header>
                <label className="mx-5 mt-4 flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-slate-500">
                    <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <input autoFocus aria-label="Buscar persona" placeholder="Nombre, cédula o teléfono" value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent py-2 text-base text-slate-900 outline-none sm:text-sm" />
                </label>
                <ul className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-3" aria-label="Personas registradas">
                    {people === null && <li className="flex justify-center p-6 text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></li>}
                    {people !== null && visible.length === 0 && <li className="p-6 text-center text-sm text-slate-500">Nadie coincide con la búsqueda.</li>}
                    {visible.map((p) => {
                        const phone = (p.telefono || '').trim();
                        const isSelected = selected === p.id;
                        return (
                            <li key={p.id}>
                                <button type="button" disabled={!phone} onClick={() => setSelected(p.id)} aria-pressed={isSelected}
                                    className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${isSelected ? 'bg-[#1E4D2B] text-[#F6F5F0]' : 'hover:bg-slate-50'} disabled:cursor-not-allowed disabled:opacity-50`}>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-bold capitalize">{formatMemberName(p).toLowerCase()}</span>
                                        <span className={`block text-xs ${isSelected ? 'text-[#D9E5DC]' : 'text-slate-500'}`}>{phone || 'Sin WhatsApp: no puede recibir avisos'}{p.id === currentId ? ' · responsable actual' : ''}</span>
                                    </span>
                                    {isSelected && <Check className="h-5 w-5 shrink-0 text-[#C9A24A]" aria-hidden="true" />}
                                </button>
                            </li>
                        );
                    })}
                </ul>
                <footer className="flex gap-2 border-t border-slate-100 p-4">
                    <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-500 hover:bg-slate-100">Cancelar</button>
                    <button type="button" onClick={save} disabled={!canSave} className="min-h-11 flex-1 rounded-xl bg-[#1E4D2B] px-4 text-sm font-black text-[#F6F5F0] transition hover:bg-[#163a20] disabled:opacity-50">
                        {busy ? 'Guardando…' : chosen ? `Elegir a ${chosen.first_name.trim().toLowerCase().replace(/^./, (c) => c.toUpperCase())}` : 'Elige una persona'}
                    </button>
                </footer>
            </div>
        </div>
    );
}
