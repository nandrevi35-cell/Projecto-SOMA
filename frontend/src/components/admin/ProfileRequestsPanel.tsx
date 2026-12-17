"use client";

import { useCallback, useEffect, useState } from 'react';
import { Check, UserRoundPen, X } from 'lucide-react';
import { toast } from 'sonner';
import { somaConfirm, somaPrompt } from '@/components/ui/SomaDialog';
import { FIELD_LABEL, STATUS_TEXT, requestValueText, type ProfileField, type RequestStatus } from '@/lib/profile';

interface AdminRequest {
    id: string;
    userId: string;
    fullName: string | null;
    cedula: string;
    field: ProfileField;
    currentValue: Record<string, string | null> | null;
    requestedValue: Record<string, string | null>;
    note: string | null;
    status: RequestStatus;
    resolutionNote: string | null;
    createdAt: string;
}

const DATE = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' });

/**
 * Lo que los socios pidieron cambiar desde su perfil (docs/perfil.md): fecha de nacimiento y
 * sexo (cambio), nombres y cédula (corrección). Aprobar lo aplica; rechazar no cambia nada.
 * Solo aparece cuando hay alguna pendiente.
 */
export default function ProfileRequestsPanel({ onApplied }: { onApplied?: () => void }) {
    const [requests, setRequests] = useState<AdminRequest[]>([]);
    const [busy, setBusy] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const response = await fetch('/api/admin/profile-requests', { cache: 'no-store' });
            if (response.ok) setRequests(await response.json());
        } catch { /* sin conexión: el panel no aparece */ }
    }, []);
    useEffect(() => { void load(); }, [load]);

    const resolve = async (request: AdminRequest, approve: boolean) => {
        let note: string | null = null;
        if (approve) {
            const ok = await somaConfirm({
                title: `¿Aprobar ${FIELD_LABEL[request.field].toLowerCase()}?`,
                message: `${request.fullName || request.cedula}: «${requestValueText(request.field, request.currentValue)}» pasará a «${requestValueText(request.field, request.requestedValue)}».`,
                confirmText: 'Aprobar y aplicar',
            });
            if (!ok) return;
        } else {
            note = await somaPrompt({ title: 'No aprobar', message: 'El socio verá el motivo en su perfil.', label: 'Motivo (opcional)', confirmText: 'No aprobar' });
            if (note === null) return;
        }
        setBusy(request.id);
        try {
            const response = await fetch(`/api/admin/profile-requests/${request.id}/${approve ? 'approve' : 'reject'}`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(note ? { note } : {}),
            });
            if (!response.ok) {
                const body = await response.json().catch(() => null);
                throw new Error(typeof body?.message === 'string' ? body.message : 'No se pudo guardar.');
            }
            toast.success(approve ? 'Cambio aplicado.' : 'Solicitud cerrada sin cambios.');
            await load();
            if (approve) onApplied?.();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar.');
        } finally { setBusy(null); }
    };

    const pending = requests.filter((r) => r.status === 'pending');
    if (pending.length === 0) return null;

    return (
        <section className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 md:mb-8 md:p-6" aria-labelledby="profile-requests">
            <div className="mb-3 flex items-center gap-2">
                <UserRoundPen className="h-5 w-5 text-amber-700" aria-hidden="true" />
                <h3 id="profile-requests" className="text-lg font-bold text-slate-800">Cambios de datos pedidos por los socios</h3>
                <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs font-bold text-amber-900">{pending.length}</span>
            </div>
            <ul className="space-y-2">
                {pending.map((request) => (
                    <li key={request.id} className="flex flex-col gap-3 rounded-xl bg-white p-3 shadow-sm sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                            <p className="font-bold text-slate-800">{request.fullName || request.cedula}</p>
                            <p className="text-sm text-slate-600">
                                <span className="font-semibold">{FIELD_LABEL[request.field]}:</span>{' '}
                                <span className="line-through decoration-slate-400">{requestValueText(request.field, request.currentValue)}</span>
                                {' → '}<strong className="text-slate-900">{requestValueText(request.field, request.requestedValue)}</strong>
                            </p>
                            {request.note && <p className="text-sm italic text-slate-500">«{request.note}»</p>}
                            <p className="text-xs text-slate-400">{STATUS_TEXT[request.status]} · {DATE.format(new Date(request.createdAt))}</p>
                        </div>
                        <div className="flex gap-2">
                            <button type="button" disabled={busy === request.id} onClick={() => { void resolve(request, false); }} className="flex min-h-11 items-center gap-1 rounded-lg border border-slate-200 px-3 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                                <X className="h-4 w-4" aria-hidden="true" /> No aprobar
                            </button>
                            <button type="button" disabled={busy === request.id} onClick={() => { void resolve(request, true); }} className="flex min-h-11 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
                                <Check className="h-4 w-4" aria-hidden="true" /> Aprobar
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
