'use client';

import { useEffect, useRef, useState } from 'react';
import { Award, CalendarRange, ChartPie, LockKeyhole, Percent, ShieldCheck, Sparkles, X } from 'lucide-react';
import ModuleCard from '@/components/admin/ModuleCard';
import { ReadOnlyNote, useConfigReadOnly } from '@/components/admin/ReadOnly';

type Policy = { thresholdPercent: number; bonusPercent: number; suspensionRetentionPercent: number; rewardPercent?: number };
type Settings = { policy: Policy; locked: boolean; year: number; supportsRewards?: boolean };
type Field = { key: keyof Policy; label: string; basis: string; icon: typeof ChartPie; max: number };
const fields: Field[] = [
  { key: 'thresholdPercent', label: 'Cumplimiento para reparto', basis: 'Sobre el interés atribuido al socio', icon: ChartPie, max: 100 },
  { key: 'bonusPercent', label: 'Bonificación del reparto', basis: 'Sobre el promedio del fondo', icon: Sparkles, max: 100 },
  { key: 'suspensionRetentionPercent', label: 'Retención a suspendidos', basis: 'Sobre el interés asignado al socio', icon: ShieldCheck, max: 100 },
];
// Premios por buen desempeño (docs/ahorro-extra.md §2.9): solo grupos con bolsas de capital. Se fija a inicio de año y
// se puede cambiar hasta aprobar el cierre; cada cambio queda en el historial de configuración.
const rewardField: Field = {
  key: 'rewardPercent', label: 'Premios por buen desempeño', icon: Award, max: 50,
  basis: 'Del interés total del año; todos aportan el mismo % y en diciembre eliges a quién premiar (0 = sin premios)',
};

export default function AnnualPolicySettings({ groupSlug, onSaved }: { groupSlug: string; onSaved?: () => void }) {
  const readOnly = useConfigReadOnly();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Policy | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/groups/${groupSlug}/annual-policy`).then(async response => {
      if (!response.ok) throw new Error('No se pudieron cargar las reglas anuales');
      const data = await response.json();
      if (!cancelled) setSettings(data);
    }).catch(error => { if (!cancelled) setStatus(error.message); });
    return () => { cancelled = true; };
  }, [groupSlug]);
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy.current) { event.preventDefault(); setOpen(false); }
      if (event.key !== 'Tab') return;
      const elements = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') || []).filter(element => !element.closest('fieldset:disabled'));
      const first = elements[0]; const last = elements[elements.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown); previousFocus?.focus(); };
  }, [open]);
  function close() { if (!busy.current) setOpen(false); }
  function show() { setDraft(settings ? { ...settings.policy } : null); if (settings) setStatus(''); setOpen(true); }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!settings || settings.locked || readOnly || busy.current) return;
    const policy = draft ?? settings.policy;
    busy.current = true; setSaving(true); setStatus('');
    try {
      const response = await fetch(`/api/admin/groups/${groupSlug}/annual-policy`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(policy),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'No se pudieron guardar las reglas');
      setSettings({ ...settings, policy: { ...policy } }); setStatus('Reglas guardadas'); onSaved?.();
    } catch (error) { setStatus(error instanceof Error ? error.message : 'No se pudieron guardar las reglas'); }
    finally { busy.current = false; setSaving(false); }
  }
  return <>
    <ModuleCard title="Reparto y cierre anual" description="Cumplimiento, bonificaciones y retención de intereses." icon={ChartPie} enabled onClick={show} statusLabel={settings ? `${settings.locked ? 'Cierre aprobado' : 'Configurable'} · ${settings.year}` : 'Cargando'} actionLabel={settings?.locked || readOnly ? 'Consultar reglas' : 'Configurar'} />
    {open && <div className="soma-sheet fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-md sm:p-6" onClick={close}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="annual-policy-title" tabIndex={-1} onClick={event => event.stopPropagation()} className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-[2rem] bg-white shadow-2xl outline-none sm:max-h-[calc(100dvh-3rem)]">
        <div className="relative shrink-0 overflow-hidden bg-[#1E4D2B] px-6 py-7 text-white sm:px-8">
          <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-14 h-56 w-56 rounded-full border-[28px] border-white/10" />
          <button type="button" onClick={close} disabled={saving} aria-label="Cerrar configuración anual" className="absolute right-4 top-4 rounded-xl bg-white/10 p-2 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50"><X size={20} /></button>
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/20 bg-white/15"><ChartPie size={25} /></div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#C9A24A]">Configuración del grupo</p>
          <h2 id="annual-policy-title" className="mt-1 pr-6 font-display text-2xl font-extrabold tracking-tight">Reparto y cierre anual</h2>
          <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold"><CalendarRange size={14} /> Ciclo {settings?.year ?? '…'}</div>
        </div>
        <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
          <div className="soma-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-8">
            {!settings ? <p role="status" className="text-sm text-slate-600">{status || 'Cargando reglas…'}</p> : <>
              {settings.locked && <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><LockKeyhole size={19} className="shrink-0" /><div><p className="font-bold">Cierre aprobado</p><p className="mt-0.5 text-xs text-amber-800">Los importes aprobados conservan estas reglas.</p></div></div>}
              {readOnly && !settings.locked && <ReadOnlyNote />}
              <fieldset disabled={settings.locked || readOnly || saving} className="space-y-3">
                {(settings.supportsRewards ? [...fields, rewardField] : fields).map(({ key, label, basis, icon: Icon, max }) => <div key={key} className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E4D2B] text-[#C9A24A]"><Icon size={20} /></span>
                  <label htmlFor={`annual-${key}`} className="min-w-0 flex-1"><span className="block text-sm font-bold text-slate-900">{label}</span><span id={`annual-basis-${key}`} className="mt-1 block text-xs text-slate-500">{basis}</span></label>
                  <span className="relative ml-auto w-28 shrink-0"><input id={`annual-${key}`} aria-label={label} aria-describedby={`annual-basis-${key}`} required type="number" min={0} max={max} step="0.01" value={draft?.[key] ?? settings.policy[key] ?? 0} onChange={event => setDraft({ ...(draft || settings.policy), [key]: Number(event.target.value) })} className="soma-percentage-input min-h-12 w-full rounded-xl border border-emerald-200 bg-white px-3 pr-9 text-center text-xl font-bold tabular-nums text-emerald-900 outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:border-slate-200 disabled:text-slate-700" /><Percent size={15} className="pointer-events-none absolute right-3 top-4 text-slate-400" /></span>
                </div>)}
              </fieldset>
              {status && <p role="status" className={`rounded-xl px-4 py-3 text-sm font-semibold ${status === 'Reglas guardadas' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{status}</p>}
            </>}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-8">
            <button type="button" onClick={close} disabled={saving} className="min-h-11 rounded-xl border border-slate-200 px-5 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">{settings?.locked || readOnly ? 'Cerrar' : 'Cancelar'}</button>
            {settings && !settings.locked && !readOnly && <button disabled={saving} className="min-h-11 rounded-xl bg-[#1E4D2B] px-5 text-sm font-bold text-[#F6F5F0] shadow-sm hover:bg-[#163a20] disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar reglas'}</button>}
          </div>
        </form>
      </div>
    </div>}
  </>;
}
