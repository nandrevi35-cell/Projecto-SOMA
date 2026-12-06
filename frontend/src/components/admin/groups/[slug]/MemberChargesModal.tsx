'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import {
    defaultSelection,
    groupTemplate,
    itemKey,
    selectionTotal,
    shortMonth,
    type TemplateItem,
} from '@/lib/memberChargeTemplate';

interface Template {
    member: { id: string; firstName: string; lastName: string; fullName?: string; isSoma: boolean };
    items: TemplateItem[];
}

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/**
 * Cuotas para socios que entran con el ciclo en marcha (docs/arranque-ciclo-2027.md): copia lo
 * que tienen los demás socios (cuota, gestión y agasajo de cada mes) y deja quitar lo que no
 * corresponde. Recorre los socios recién agregados uno por uno.
 */
export default function MemberChargesModal({ groupSlug, memberIds, onClose, onAssigned }: {
    groupSlug: string;
    memberIds: string[];
    onClose: () => void;
    onAssigned: () => void;
}) {
    const [index, setIndex] = useState(0);
    const [template, setTemplate] = useState<Template | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const userId = memberIds[index];

    useEffect(() => {
        if (!userId) return;
        let cancelled = false;
        setLoading(true);
        fetch(`/api/admin/groups/${encodeURIComponent(groupSlug)}/members/${encodeURIComponent(userId)}/charges`, { cache: 'no-store' })
            .then(async (res) => {
                const body: unknown = await res.json().catch(() => null);
                if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudieron cargar las cuotas'));
                return body as Template;
            })
            .then((data) => {
                if (cancelled) return;
                setTemplate(data);
                setSelected(defaultSelection(data.items));
            })
            .catch((e) => {
                if (cancelled) return;
                toast.error(e instanceof Error ? e.message : 'No se pudieron cargar las cuotas');
                setTemplate(null);
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [groupSlug, userId]);

    const rows = useMemo(() => groupTemplate(template?.items ?? []), [template]);
    const total = selectionTotal(template?.items ?? [], selected);
    const count = (template?.items ?? []).filter((i) => !i.alreadyHas && selected.has(itemKey(i))).length;
    const nothingToCopy = !loading && template !== null && template.items.every((i) => i.alreadyHas);

    function next() {
        if (index + 1 < memberIds.length) setIndex(index + 1);
        else onClose();
    }

    function toggle(item: TemplateItem) {
        if (item.alreadyHas) return;
        setSelected((prev) => {
            const copy = new Set(prev);
            const key = itemKey(item);
            if (copy.has(key)) copy.delete(key); else copy.add(key);
            return copy;
        });
    }

    function toggleRow(items: TemplateItem[]) {
        const open = items.filter((i) => !i.alreadyHas);
        const allOn = open.every((i) => selected.has(itemKey(i)));
        setSelected((prev) => {
            const copy = new Set(prev);
            for (const i of open) if (allOn) copy.delete(itemKey(i)); else copy.add(itemKey(i));
            return copy;
        });
    }

    async function assign() {
        if (!template || !count || busy) return;
        setBusy(true);
        try {
            const items = template.items.filter((i) => !i.alreadyHas && selected.has(itemKey(i))).map(({ type, period }) => ({ type, period }));
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupSlug)}/members/${encodeURIComponent(userId)}/charges`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items }),
            });
            const body = await res.json().catch(() => null) as { created?: number; welcomeSent?: boolean } | null;
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudieron asignar'));
            toast.success(`${body?.created ?? count} cuotas asignadas a ${template.member.firstName}${body?.welcomeSent ? '. Le enviamos la bienvenida.' : ''}`);
            onAssigned();
            next();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudieron asignar');
        } finally {
            setBusy(false);
        }
    }

    if (!userId) return null;
    const name = template ? (template.member.fullName || `${template.member.lastName ?? ''} - ${template.member.firstName}`).trim() : '';

    return (
        <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="member-charges-title">
            <div className="absolute inset-0 bg-[#13251A]/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-[#F6F5F0] text-[#13251A] shadow-2xl">
                <header className="flex items-start gap-3 bg-[#1E4D2B] px-5 py-4 text-[#F6F5F0]">
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#C9A24A]">
                            Cuotas del socio nuevo{memberIds.length > 1 ? ` · ${index + 1} de ${memberIds.length}` : ''}
                        </p>
                        <h2 id="member-charges-title" className="truncate font-display text-xl font-extrabold capitalize">{loading ? 'Cargando…' : name.toLowerCase()}</h2>
                        <p className="text-sm text-[#D9E5DC]">Lo mismo que tienen los demás socios. Toca un mes para quitarlo.</p>
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"><X size={20} /></button>
                </header>

                <div className="flex-1 overflow-y-auto px-5 py-4">
                    {loading ? (
                        <p className="py-8 text-center text-sm text-[#4B5A50]">Buscando las cuotas del grupo…</p>
                    ) : !template || template.items.length === 0 ? (
                        <p className="py-8 text-center text-sm text-[#4B5A50]">Los demás socios todavía no tienen cuotas. Créalas para todos desde Caja → «Crear valores del año».</p>
                    ) : nothingToCopy ? (
                        <p className="py-8 text-center text-sm text-[#4B5A50]">Ya tiene todas las cuotas que tienen los demás.</p>
                    ) : (
                        <div className="flex flex-col gap-5">
                            {rows.map((row) => {
                                const open = row.items.filter((i) => !i.alreadyHas);
                                const allOn = open.length > 0 && open.every((i) => selected.has(itemKey(i)));
                                const each = row.items[0]?.amount ?? 0;
                                return (
                                    <section key={row.type} aria-label={row.label}>
                                        <div className="mb-2 flex items-center justify-between gap-2">
                                            <p className="text-sm font-extrabold">
                                                {row.label} <span className="font-semibold text-[#4B5A50]">· {money(Number(each))}{row.items.length > 1 ? ' al mes' : ''}</span>
                                            </p>
                                            {open.length > 0 && (
                                                <button type="button" onClick={() => toggleRow(row.items)} className="min-h-11 rounded-xl px-3 text-sm font-bold text-[#1E4D2B] hover:bg-[#E7F0E9]">
                                                    {allOn ? 'Quitar todo' : 'Poner todo'}
                                                </button>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                                            {row.items.map((item) => {
                                                const on = item.alreadyHas || selected.has(itemKey(item));
                                                const label = row.type === 'agasajo' ? `Vence ${new Date(item.dueDate).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' })}` : shortMonth(item.period);
                                                return (
                                                    <button
                                                        key={itemKey(item)}
                                                        type="button"
                                                        aria-pressed={on}
                                                        disabled={item.alreadyHas}
                                                        onClick={() => toggle(item)}
                                                        title={item.alreadyHas ? 'Ya lo tiene' : undefined}
                                                        className={`flex min-h-11 items-center justify-center gap-1 rounded-xl border text-sm font-bold transition ${row.type === 'agasajo' ? 'col-span-2' : ''} ${
                                                            item.alreadyHas ? 'cursor-default border-transparent bg-[#E2E6E1] text-[#7A867D]'
                                                                : on ? 'border-[#1E4D2B] bg-[#1E4D2B] text-[#F6F5F0]'
                                                                    : 'border-dashed border-[#B9C4BC] bg-white text-[#7A867D] line-through'}`}
                                                    >
                                                        {on && !item.alreadyHas && <Check size={14} aria-hidden="true" />}
                                                        {label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </section>
                                );
                            })}
                            {(template.items.some((i) => i.alreadyHas)) && (
                                <p className="text-xs text-[#4B5A50]">En gris: lo que ya tiene asignado.</p>
                            )}
                        </div>
                    )}
                </div>

                <footer className="flex flex-col gap-2 border-t border-[#DDE3DE] bg-white px-5 py-4 sm:flex-row sm:items-center">
                    <div className="flex-1">
                        <p className="text-xs font-bold uppercase tracking-[0.06em] text-[#4B5A50]">Se le asignan</p>
                        <p className="font-display text-2xl font-extrabold text-[#1E4D2B]">{money(total)} <span className="text-sm font-semibold text-[#4B5A50]">en {count} {count === 1 ? 'cuota' : 'cuotas'}</span></p>
                    </div>
                    <div className="flex gap-2">
                        <button type="button" onClick={next} disabled={busy} className="min-h-11 flex-1 rounded-xl px-4 text-sm font-bold text-[#4B5A50] hover:bg-[#EEF1EE] sm:flex-none">
                            {index + 1 < memberIds.length ? 'Omitir' : 'Ahora no'}
                        </button>
                        <button type="button" onClick={assign} disabled={busy || !count} className="min-h-11 flex-1 rounded-xl bg-[#C9A24A] px-5 text-sm font-extrabold text-[#1E2A12] transition hover:bg-[#D6B25C] disabled:opacity-50 sm:flex-none">
                            {busy ? 'Asignando…' : 'Asignar cuotas'}
                        </button>
                    </div>
                </footer>
            </div>
        </div>
    );
}
