'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

export default function ReceiptAutomationSettings({ groupId, groupSlug, onSaved }: { groupId: string; groupSlug: string; onSaved?: () => void }) {
  const [config, setConfig] = useState<{ enabled: boolean; dailyCap: number; destinationAccount: string; destinationName: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setConfig(null);
    setLoadError(false);
    fetch(`/api/admin/groups/${groupId}/receipt-automation`).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!cancelled) setConfig(data);
    }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [groupId]);

  const save = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/groups/${groupId}/receipt-automation`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config),
      });
      if (!response.ok) throw new Error('No se pudo guardar la automatización');
      toast.success('Automatización guardada');
      onSaved?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
    } finally { setSaving(false); }
  };

  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <h3 className="font-bold text-slate-900">Asignación de comprobantes</h3>
    {loadError ? <p className="mt-3 text-sm text-rose-700">No se pudo consultar la configuración.</p> : !config ? <p className="mt-3 text-sm text-slate-500">Cargando…</p> : <div className="mt-4 grid gap-4 sm:flex sm:flex-wrap sm:items-end sm:gap-5">
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700">
        <input type="checkbox" checked={config.enabled} onChange={event => setConfig({ ...config, enabled: event.target.checked })} className="h-5 w-5 accent-emerald-600" /> Asignación automática
      </label>
      <label className="text-sm font-semibold text-slate-700">Cuenta de destino
        <input type="text" inputMode="numeric" value={config.destinationAccount || ''} onChange={event => setConfig({ ...config, destinationAccount: event.target.value.replace(/[^0-9]/g, '') })} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-200 p-2 text-base sm:w-52 sm:text-sm" />
      </label>
      <label className="text-sm font-semibold text-slate-700">Titular de la cuenta receptora
        <input type="text" maxLength={160} value={config.destinationName || ''} onChange={event => setConfig({ ...config, destinationName: event.target.value })} className="mt-1 block min-h-11 w-full max-w-full rounded-lg border border-slate-200 p-2 text-base sm:w-72 sm:text-sm" />
      </label>
      <label className="text-sm font-semibold text-slate-700">Máximo diario
        <input type="number" min={1} max={500} value={config.dailyCap} onChange={event => setConfig({ ...config, dailyCap: Number(event.target.value) })} className="mt-1 block min-h-11 w-28 rounded-lg border border-slate-200 p-2 text-base sm:text-sm" />
      </label>
      <button type="button" disabled={saving || !Number.isInteger(config.dailyCap) || config.dailyCap < 1 || config.dailyCap > 500} onClick={save} className="min-h-11 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar'}</button>
    </div>}
    <p className="mt-4 text-sm text-slate-600">Pichincha puede mostrar solo los últimos cuatro dígitos. Se aceptan cuando coinciden con la cuenta y el nombre completo del titular configurados.</p>
    <p className="mt-4 text-sm text-slate-600">Socios en varios grupos: incluir <code className="font-semibold text-emerald-800">#grupo:{groupSlug}</code> al enviar el comprobante.</p>
  </section>;
}
