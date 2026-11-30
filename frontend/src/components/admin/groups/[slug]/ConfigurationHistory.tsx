'use client';

import { useEffect, useState } from 'react';

type Entry = { id: string; section: string; actor_name: string | null; changed_at: string; previous_config: Record<string, unknown>; applied_config: Record<string, unknown> };
const labels: Record<string, string> = {
  annual_policy: 'Reglas del ciclo anual', thresholdPercent: 'Cumplimiento (%)', bonusPercent: 'Bonificación (%)', suspensionRetentionPercent: 'Retención a suspendidos (%)', rewardPercent: 'Premios por desempeño (%)',
  baseline: 'Configuración inicial', savings_groups: 'Reglas del grupo', auto_payment_config: 'Comprobantes', notification_automation_config: 'Avisos automáticos',
  fees: 'Cuotas', agasajo: 'Agasajo', loans: 'Préstamos', adminFee: 'Administración', extraActivity: 'Actividades', receipts: 'Comprobantes',
  enabled: 'Habilitado', amount: 'Monto', interestRate: 'Tasa de interés', maxAmount: 'Monto máximo', paymentDayOfMonth: 'Día de vencimiento', skipDecember: 'Sin cuota en diciembre',
  months: 'Mes de vencimiento', frequency: 'Periodicidad', fineType: 'Tipo de multa', fineAmount: 'Multa fija', finePercentage: 'Porcentaje de multa',
  fineDailyPercentage: 'Porcentaje diario', fineInitialPercentage: 'Porcentaje inicial', fineDailyPercentageStep: 'Incremento diario',
  destinationAccount: 'Cuenta receptora', daily_cap: 'Límite diario', payment_days: 'Días de aviso', fine_notice_enabled: 'Avisos de multa',
  fine_notice_interval_days: 'Intervalo de avisos', dry_run: 'Solo vista previa',
};
const values: Record<string, string> = { monthly: 'Mensual', none: 'Sin multa', fixed: 'Fija', percentage_fixed: 'Porcentaje fijo', daily_simple: 'Diaria', step_cumulative: 'Acumulativa' };
const display = (value: unknown): string => value === undefined || value === null ? 'Sin configurar' : typeof value === 'boolean' ? (value ? 'Sí' : 'No') : Array.isArray(value) ? value.join(', ') : values[String(value)] || String(value);

export function configurationChanges(previous: Record<string, unknown>, applied: Record<string, unknown>, prefix = ''): { label: string; before: string; after: string }[] {
  return [...new Set([...Object.keys(previous), ...Object.keys(applied)])].flatMap(key => {
    if (!labels[key]) return [];
    const before = previous[key]; const after = applied[key];
    if (JSON.stringify(before) === JSON.stringify(after)) return [];
    if ((before && typeof before === 'object' && !Array.isArray(before)) || (after && typeof after === 'object' && !Array.isArray(after))) {
      return configurationChanges((before || {}) as Record<string, unknown>, (after || {}) as Record<string, unknown>, `${labels[key]} · `);
    }
    return [{ label: prefix + labels[key], before: display(before), after: display(after) }];
  });
}

export default function ConfigurationHistory({ groupSlug, revision }: { groupSlug: string; revision: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(`/api/admin/groups/${groupSlug}/config-history`, { signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(); setEntries(await response.json()); setError(false); })
      .catch(error => { if (error.name !== 'AbortError') setError(true); });
    return () => controller.abort();
  }, [groupSlug, revision, open]);
  return <section className="rounded-2xl border border-slate-200 bg-white p-6">
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="min-h-11 font-bold text-slate-900">Historial de configuración {open ? '−' : '+'}</button>
    {open && <div className="mt-4 space-y-3">
      {error ? <p role="alert" className="text-sm text-rose-700">No se pudo cargar el historial.</p> : entries.length === 0 ? <p className="text-sm text-slate-500">Sin cambios registrados.</p> : entries.map(entry => <details key={entry.id} className="rounded-xl border border-slate-200 p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">{labels[entry.section]} · {new Intl.DateTimeFormat('es-EC', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Guayaquil' }).format(new Date(entry.changed_at))} · {entry.actor_name?.trim() && entry.actor_name.trim() !== '-' ? entry.actor_name : 'Sistema'}</summary>
        <dl className="mt-3 space-y-2 text-sm">{configurationChanges(entry.previous_config, entry.applied_config).map(change => <div key={change.label} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-2"><dt className="text-slate-600">{change.label}</dt><dd><span className="text-slate-400">{change.before}</span> → <span className="font-semibold text-emerald-800">{change.after}</span></dd></div>)}</dl>
      </details>)}
    </div>}
  </section>;
}
