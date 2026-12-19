"use client";

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Trash2, UserX, X } from 'lucide-react';
import { toast } from 'sonner';
import { somaConfirm, somaPrompt } from '@/components/ui/SomaDialog';
import { deletionOutcomeText, type DeletionPlan } from '@/lib/accountDeletion';

interface AdminDeletionRequest {
    id: string;
    userId: string | null;
    fullName: string;
    cedulaHint: string | null;
    reason: string | null;
    status: string;
    createdAt: string;
    plan: DeletionPlan | null;
}

const DATE = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' });

/**
 * Socios que pidieron eliminar su cuenta (docs/eliminar-cuenta.md, exigido por Google Play).
 * Sin dinero en el libro la cuenta se borra; con dinero se cierra (sin datos personales, sin
 * entrar). Mientras siga en un ciclo abierto, el panel dice qué falta. Solo aparece con
 * solicitudes pendientes.
 */
export default function DeletionRequestsPanel({ onApplied }: { onApplied?: () => void }) {
    const [requests, setRequests] = useState<AdminDeletionRequest[]>([]);
    const [busy, setBusy] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const response = await fetch('/api/admin/profile-requests/deletion', { cache: 'no-store' });
            if (response.ok) setRequests(await response.json());
        } catch { /* sin conexión: el panel no aparece */ }
    }, []);
    useEffect(() => { void load(); }, [load]);

    const resolve = async (request: AdminDeletionRequest, complete: boolean) => {
        let note: string | null = null;
        if (complete) {
            const outcome = request.plan?.outcome ?? 'closed';
            const ok = await somaConfirm({
                title: outcome === 'deleted' ? '¿Eliminar la cuenta?' : '¿Cerrar la cuenta?',
                message: `${request.fullName}: ${deletionOutcomeText(outcome)} No se puede deshacer.`,
                confirmText: outcome === 'deleted' ? 'Eliminar cuenta' : 'Cerrar cuenta',
                danger: true,
            });
            if (!ok) return;
        } else {
            note = await somaPrompt({ title: 'Ahora no', message: 'El socio verá el motivo en su perfil.', label: 'Motivo (opcional)', confirmText: 'Responder' });
            if (note === null) return;
        }
        setBusy(request.id);
        try {
            const response = await fetch(`/api/admin/profile-requests/deletion/${request.id}/${complete ? 'complete' : 'reject'}`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(note ? { note } : {}),
            });
            if (!response.ok) {
                const body = await response.json().catch(() => null);
                throw new Error(typeof body?.message === 'string' ? body.message : 'No se pudo guardar.');
            }
            toast.success(complete ? 'Cuenta atendida.' : 'Respuesta guardada.');
            await load();
            if (complete) onApplied?.();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar.');
        } finally { setBusy(null); }
    };

    const pending = requests.filter((r) => r.status === 'pending');
    if (pending.length === 0) return null;

    return (
        <section className="mb-4 rounded-2xl border border-rose-200 bg-rose-50/60 p-4 md:mb-8 md:p-6" aria-labelledby="deletion-requests">
            <div className="mb-3 flex items-center gap-2">
                <UserX className="h-5 w-5 text-rose-700" aria-hidden="true" />
                <h3 id="deletion-requests" className="text-lg font-bold text-slate-800">Socios que pidieron eliminar su cuenta</h3>
                <span className="rounded-full bg-rose-200 px-2 py-0.5 text-xs font-bold text-rose-900">{pending.length}</span>
            </div>
            <ul className="space-y-2">
                {pending.map((request) => {
                    const blocked = Boolean(request.plan?.blockers.length);
                    return (
                        <li key={request.id} className="flex flex-col gap-3 rounded-xl bg-white p-3 shadow-sm sm:flex-row sm:items-center">
                            <div className="min-w-0 flex-1">
                                <p className="font-bold text-slate-800">{request.fullName}{request.cedulaHint && <span className="ml-2 whitespace-nowrap text-sm font-medium text-slate-400">cédula {request.cedulaHint}</span>}</p>
                                {request.reason && <p className="text-sm italic text-slate-500">«{request.reason}»</p>}
                                {request.plan && !blocked && <p className="text-sm text-slate-600">{deletionOutcomeText(request.plan.outcome)}</p>}
                                {request.plan?.blockers.map((blocker) => (
                                    <p key={blocker} className="mt-1 flex gap-1.5 text-sm font-medium text-amber-800">
                                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{blocker}
                                    </p>
                                ))}
                                <p className="text-xs text-slate-400">Pedida el {DATE.format(new Date(request.createdAt))}</p>
                            </div>
                            <div className="flex gap-2">
                                <button type="button" disabled={busy === request.id} onClick={() => { void resolve(request, false); }} className="flex min-h-11 items-center gap-1 rounded-lg border border-slate-200 px-3 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                                    <X className="h-4 w-4" aria-hidden="true" /> Ahora no
                                </button>
                                <button type="button" disabled={busy === request.id || blocked || !request.plan} onClick={() => { void resolve(request, true); }} className="flex min-h-11 items-center gap-1 rounded-lg bg-rose-600 px-3 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50">
                                    <Trash2 className="h-4 w-4" aria-hidden="true" /> {request.plan?.outcome === 'deleted' ? 'Eliminar cuenta' : 'Cerrar cuenta'}
                                </button>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
