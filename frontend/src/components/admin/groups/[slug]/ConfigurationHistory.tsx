'use client';

import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import ModuleCard from '@/components/admin/ModuleCard';
import { SettingDialog } from './config/brand';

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
  return <>
    <ModuleCard title="Historial de configuración" icon={History} enabled
      description="Quién cambió cada regla del grupo y cuándo, con el antes y el después."
      statusLabel="Registro" actionLabel="Ver cambios" onClick={() => setOpen(true)} />
    {open && <SettingDialog interactive label="Historial de configuración" onClose={() => setOpen(false)}>
    <div className="space-y-2">
      {error ? <p role="alert" className="text-sm text-rose-700">No se pudo cargar el historial.</p> : entries.length === 0 ? <p className="text-sm text-[#4B5A50]">Sin cambios registrados.</p> : entries.map(entry => <details key={entry.id} className="group rounded-2xl bg-[#F6F7F4] p-3.5">
        <summary className="cursor-pointer list-none text-sm text-[#13251A]">
          <span className="font-bold">{labels[entry.section]}</span>
          <span className="block text-xs text-[#4B5A50]">{new Intl.DateTimeFormat('es-EC', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Guayaquil' }).format(new Date(entry.changed_at))} · {entry.actor_name?.trim() && entry.actor_name.trim() !== '-' ? entry.actor_name : 'Sistema'}</span>
        </summary>
        <dl className="mt-3 space-y-2 text-sm">{configurationChanges(entry.previous_config, entry.applied_config).map(change => <div key={change.label} className="flex flex-wrap justify-between gap-2 border-t border-[#E7ECE8] pt-2"><dt className="text-[#4B5A50]">{change.label}</dt><dd><span className="text-[#8A8F87] line-through decoration-1">{change.before}</span> → <span className="font-bold text-[#1E4D2B]">{change.after}</span></dd></div>)}</dl>
      </details>)}
    </div>
    </SettingDialog>}
  </>;
}
