'use client';

import { useEffect, useState } from 'react';
import { LockKeyhole, Percent } from 'lucide-react';

type Policy = { thresholdPercent: number; bonusPercent: number; suspensionRetentionPercent: number };
type Settings = { policy: Policy; locked: boolean; year: number };
const fields: [keyof Policy, string][] = [
  ['thresholdPercent', 'Cumplimiento sobre el interés atribuido'],
  ['bonusPercent', 'Bonificación sobre el promedio del fondo'],
  ['suspensionRetentionPercent', 'Retención de interés a suspendidos'],
];
export default function AnnualPolicySettings({ groupSlug, onSaved }: { groupSlug: string; onSaved?: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/groups/${groupSlug}/annual-policy`).then(async response => {
      if (!response.ok) throw new Error('No se pudieron cargar las reglas anuales');
      const data = await response.json();
      if (!cancelled) setSettings(data);
    }).catch(error => { if (!cancelled) setStatus(error.message); });
    return () => { cancelled = true; };
  }, [groupSlug]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!settings || settings.locked || saving) return;
    setSaving(true); setStatus('');
    try {
      const response = await fetch(`/api/admin/groups/${groupSlug}/annual-policy`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings.policy),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'No se pudieron guardar las reglas');
      setStatus('Reglas guardadas'); onSaved?.();
    } catch (error) { setStatus(error instanceof Error ? error.message : 'No se pudieron guardar las reglas'); }
    finally { setSaving(false); }
  }
  return <form onSubmit={save} className="rounded-2xl border border-slate-200 bg-white p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold text-slate-900">Reglas del ciclo anual{settings ? ` · ${settings.year}` : ''}</h3>{settings?.locked && <span className="inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"><LockKeyhole size={16} /> Fijadas para este ciclo</span>}</div>
    {!settings ? <p className="mt-4 text-sm text-slate-600">{status || 'Cargando reglas…'}</p> : <>
      <fieldset disabled={settings.locked || saving} className="mt-5 grid gap-5 sm:grid-cols-3">
        {fields.map(([key, label]) => <label key={key} className="text-sm font-medium text-slate-700">{label}<span className="relative mt-2 block"><input required type="number" min={0} max={100} step="0.01" value={settings.policy[key]} onChange={event => setSettings({ ...settings, policy: { ...settings.policy, [key]: Number(event.target.value) } })} className="min-h-11 w-full rounded-xl border border-slate-200 px-3 pr-9 font-bold text-slate-900 focus:border-emerald-600 focus:outline-none disabled:bg-slate-50" /><Percent size={16} className="absolute right-3 top-3.5 text-slate-400" /></span></label>)}
      </fieldset>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4"><p className="text-sm text-slate-600">{settings.locked ? 'Este ciclo ya tiene actividad financiera. Sus reglas se conservan.' : 'Editables hasta el primer cargo, préstamo o cierre del ciclo.'}</p>{!settings.locked && <button disabled={saving} className="min-h-11 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar reglas'}</button>}</div>
      {status && <p role="status" className="mt-3 text-sm font-medium text-slate-700">{status}</p>}
    </>}
  </form>;
}
