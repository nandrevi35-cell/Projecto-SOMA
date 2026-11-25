import { FormEvent, useEffect, useRef, useState } from 'react';
import { CalendarDays, MinusCircle, PlusCircle, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import SomaSelect from '@/components/ui/SomaSelect';

interface Adjustment {
    id: string;
    target: 'collected' | 'planned';
    amount: string;
    description: string;
    effective_date: string;
}

interface Props {
    isOpen: boolean;
    onClose: () => void;
    groupId: string;
    year: number;
}

const money = (value: number) => `${value < 0 ? '−' : '+'}$${Math.abs(value).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function InterestAdjustmentsModal({ isOpen, onClose, groupId, year }: Props) {
    const [items, setItems] = useState<Adjustment[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [target, setTarget] = useState<'collected' | 'planned'>('collected');
    const [amount, setAmount] = useState('');
    const [description, setDescription] = useState('');
    const [effectiveDate, setEffectiveDate] = useState(`${year}-01-01`);
    const [confirmDelete, setConfirmDelete] = useState<Adjustment | null>(null);
    const [removing, setRemoving] = useState(false);
    const cancelDeleteRef = useRef<HTMLButtonElement>(null);

    const load = async () => {
        setLoading(true);
        try {
            const response = await fetch(`/api/admin/charges/group/${groupId}/interest-adjustments?year=${year}`);
            if (!response.ok) throw new Error('load failed');
            setItems(await response.json());
        } catch {
            toast.error('No se pudieron cargar los ajustes de intereses');
        } finally { setLoading(false); }
    };

    useEffect(() => { if (isOpen) { setEffectiveDate(`${year}-01-01`); load(); } }, [isOpen, groupId, year]);
    useEffect(() => { if (!isOpen) setConfirmDelete(null); }, [isOpen]);
    useEffect(() => { if (confirmDelete) cancelDeleteRef.current?.focus(); }, [confirmDelete]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const numericAmount = Number(amount);
        if (!description.trim() || !Number.isFinite(numericAmount) || numericAmount === 0) {
            toast.error('Indica un importe distinto de cero y una descripción');
            return;
        }
        setSaving(true);
        try {
            const response = await fetch(`/api/admin/charges/group/${groupId}/interest-adjustments`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ target, amount: numericAmount, description, effectiveDate }),
            });
            if (!response.ok) throw new Error('save failed');
            toast.success('Ajuste de simulación registrado');
            setAmount(''); setDescription('');
            await load();
            window.dispatchEvent(new CustomEvent('interest-simulation-adjustments-changed', { detail: { groupId, year } }));
        } catch { toast.error('No se pudo registrar el ajuste'); }
        finally { setSaving(false); }
    };

    const remove = async (id: string) => {
        setRemoving(true);
        try {
            const response = await fetch(`/api/admin/charges/group/${groupId}/interest-adjustments/${id}`, { method: 'DELETE' });
            if (!response.ok) throw new Error('delete failed');
            toast.success('Ajuste eliminado');
            setConfirmDelete(null);
            await load();
            window.dispatchEvent(new CustomEvent('interest-simulation-adjustments-changed', { detail: { groupId, year } }));
        } catch { toast.error('No se pudo eliminar el ajuste'); }
        finally { setRemoving(false); }
    };

    if (!isOpen) return null;
    const total = items.reduce((sum, item) => sum + Number(item.amount), 0);
    return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="interest-adjustments-title" onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        if (confirmDelete) setConfirmDelete(null);
        else onClose();
    }}>
        <div className="h-[100dvh] w-full overflow-y-auto bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-3xl">
            <header className="flex items-start justify-between gap-3 border-b border-slate-100 p-4 sm:p-6">
                <div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-widest text-amber-600">Solo simulación</p><h2 id="interest-adjustments-title" className="mt-1 text-xl font-black text-slate-800">Ajustes de intereses · {year}</h2><p className="mt-1 text-sm text-slate-500">No modifica préstamos, comprobantes ni capital disponible.</p></div>
                <button onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar"><X className="h-5 w-5" /></button>
            </header>
            <form onSubmit={submit} className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 sm:p-6">
                <SomaSelect label="Afecta a" value={target} onChange={value => setTarget(value as 'collected' | 'planned')} accent="amber" options={[{ value: 'collected', label: 'Interés ya cobrado' }, { value: 'planned', label: 'Interés total planificado / proyección' }]} />
                <label className="text-xs font-bold text-slate-600">Importe (+ / −)<input value={amount} onChange={event => setAmount(event.target.value)} type="number" step="0.01" placeholder="Ej. -25.00" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-amber-400" /></label>
                <label className="text-xs font-bold text-slate-600">Fecha efectiva<input value={effectiveDate} onChange={event => setEffectiveDate(event.target.value)} type="date" min={`${year}-01-01`} max={`${year}-12-31`} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-amber-400" /></label>
                <label className="text-xs font-bold text-slate-600">Motivo<input value={description} onChange={event => setDescription(event.target.value)} maxLength={300} placeholder="Ej. escenario conservador" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-amber-400" /></label>
                <button disabled={saving} className="sm:col-span-2 flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-black text-white transition hover:bg-amber-600 disabled:opacity-60"><PlusCircle className="h-4 w-4" />{saving ? 'Guardando…' : 'Registrar ajuste'}</button>
            </form>
            <section className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6"><div className="mb-4 flex items-center justify-between"><h3 className="font-black text-slate-800">Historial del año</h3><span className={`text-sm font-black ${total < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{money(total)}</span></div>
                {loading ? <p className="py-8 text-center text-sm text-slate-400">Cargando…</p> : items.length === 0 ? <p className="rounded-2xl bg-slate-50 p-5 text-center text-sm text-slate-500">Aún no hay ajustes para este año.</p> : <ul className="divide-y divide-slate-100">{items.map(item => <li key={item.id} className="flex items-center gap-3 py-3"><div className={`rounded-full p-2 ${Number(item.amount) < 0 ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'}`}>{Number(item.amount) < 0 ? <MinusCircle className="h-4 w-4" /> : <PlusCircle className="h-4 w-4" />}</div><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-slate-700">{item.description}</p><p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400"><CalendarDays className="h-3 w-3" />{new Date(`${item.effective_date}T00:00:00`).toLocaleDateString('es-EC')} · {item.target === 'collected' ? 'Cobrado' : 'Planificado'}</p></div><span className={`text-sm font-black ${Number(item.amount) < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{money(Number(item.amount))}</span><button onClick={() => setConfirmDelete(item)} type="button" className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Eliminar ajuste ${item.description}`}><Trash2 className="h-4 w-4" /></button></li>)}</ul>}
            </section>
        </div>
        {confirmDelete && <div className="soma-sheet fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="confirm-adjustment-delete-title">
            <div className="w-full max-w-md rounded-2xl border border-rose-100 bg-white p-6 shadow-2xl">
                <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-rose-50 text-rose-700"><Trash2 size={20} aria-hidden="true" /></div>
                <h3 id="confirm-adjustment-delete-title" className="text-lg font-black text-slate-900">Eliminar ajuste de simulación</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">Se eliminará «{confirmDelete.description}» ({money(Number(confirmDelete.amount))}). El reparto se recalculará automáticamente.</p>
                <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <button ref={cancelDeleteRef} type="button" disabled={removing} onClick={() => setConfirmDelete(null)} className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancelar</button>
                    <button type="button" disabled={removing} onClick={() => remove(confirmDelete.id)} className="min-h-11 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50">{removing ? 'Eliminando…' : 'Eliminar ajuste'}</button>
                </div>
            </div>
        </div>}
    </div>;
}
