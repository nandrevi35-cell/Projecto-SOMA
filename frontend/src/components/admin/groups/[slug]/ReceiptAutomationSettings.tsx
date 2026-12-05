'use client';

import { useEffect, useState } from 'react';
import { ReceiptText } from 'lucide-react';
import { toast } from 'sonner';
import ModuleCard from '@/components/admin/ModuleCard';
import { EffectRow, GoldSwitch, SettingDialog, SettingHero, SettingNote, SettingPanel, fieldClass, primaryButtonClass } from './config/brand';

type Config = { enabled: boolean; dailyCap: number; destinationAccount: string; destinationName: string };

/**
 * "Comprobantes por WhatsApp" en Configuración: si SOMA registra solo los comprobantes que
 * calzan exacto, a qué cuenta deben ir y cuántos por día como máximo.
 */
export default function ReceiptAutomationSettings({ groupId, groupSlug, onSaved }: { groupId: string; groupSlug: string; onSaved?: () => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [saved, setSaved] = useState<Config | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setConfig(null);
    setLoadError(false);
    fetch(`/api/admin/groups/${groupId}/receipt-automation`).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as Config;
      if (!cancelled) { setConfig(data); setSaved(data); }
    }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [groupId]);

  const dirty = !!config && !!saved && JSON.stringify({ ...config, enabled: saved.enabled }) !== JSON.stringify(saved);
  const validCap = !!config && Number.isInteger(config.dailyCap) && config.dailyCap >= 1 && config.dailyCap <= 500;

  const persist = async (next: Config, message: string) => {
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/groups/${groupId}/receipt-automation`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error('No se pudo guardar la automatización');
      setSaved(next);
      toast.success(message);
      onSaved?.();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
      return false;
    } finally { setSaving(false); }
  };
  const save = () => { if (config) void persist(config, 'Comprobantes guardados'); };
  // El interruptor guarda al instante, solo el encendido (lo demás espera su botón Guardar).
  const toggle = async () => {
    if (!config || !saved || saving) return;
    const enabled = !saved.enabled;
    if (await persist({ ...saved, enabled }, enabled ? 'Registro automático encendido' : 'Registro automático apagado')) {
      setConfig({ ...config, enabled });
    }
  };

  const status = loadError ? 'No se pudo consultar'
    : !config ? 'Consultando…'
    : saved?.enabled ? 'Se registran solos cuando calzan exacto' : 'Solo se registran a mano';

  const content = <section aria-labelledby="receipts-title" className="flex w-full flex-col gap-3 text-[#13251A]">
    <SettingHero id="receipts-title" icon={<ReceiptText size={24} />} title="Comprobantes por WhatsApp" status={status} active={!!saved?.enabled}
      action={saved && <GoldSwitch checked={saved.enabled} disabled={saving} labelledBy="receipts-title" onClick={() => void toggle()} />} />

    {config && <SettingPanel label="Cuenta que recibe los pagos">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-bold">Número de cuenta
          <input type="text" inputMode="numeric" value={config.destinationAccount || ''} onChange={event => setConfig({ ...config, destinationAccount: event.target.value.replace(/[^0-9]/g, '') })} className={fieldClass} />
        </label>
        <label className="text-sm font-bold">Máximo por día
          <input type="number" min={1} max={500} value={config.dailyCap} onChange={event => setConfig({ ...config, dailyCap: Number(event.target.value) })} className={fieldClass} />
        </label>
        <label className="text-sm font-bold sm:col-span-2">Titular de la cuenta
          <input type="text" maxLength={160} value={config.destinationName || ''} onChange={event => setConfig({ ...config, destinationName: event.target.value })} className={fieldClass} />
        </label>
      </div>
      {dirty && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={saving || !validCap} onClick={save} className={`${primaryButtonClass} flex-1 sm:flex-none`}>{saving ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" disabled={saving} onClick={() => setConfig(saved)} className="min-h-11 rounded-xl px-4 text-sm font-bold text-[#4B5A50] hover:bg-[#EEF4EF]">Cancelar</button>
      </div>}
    </SettingPanel>}

    <SettingPanel label="Cómo se registran solos">
      <EffectRow glyph="=" title="Solo si calza exacto" text="El monto cubre justo lo que el socio debe, con número de comprobante y fecha. Si no, queda en Revisar Pagos." />
      <EffectRow glyph="#" title="A la cuenta del grupo" text="Pichincha puede mostrar solo los últimos 4 dígitos: se acepta cuando coinciden con la cuenta y el titular de arriba." bg="#F5ECD3" fg="#7A5B12" />
      <EffectRow glyph="2" title="Socios en dos grupos" text={<>SOMA usa el grupo de WhatsApp vinculado o lo que escribió; si no, le pregunta. También pueden poner <code className="font-semibold text-[#1E4D2B]">#grupo:{groupSlug}</code> en la foto.</>} bg="#D6E1F2" fg="#1B3B6E" />
    </SettingPanel>

    {loadError && <SettingNote tone="lock">No se pudo consultar la configuración de comprobantes. Recarga la página.</SettingNote>}
  </section>;
  return <>
    <ModuleCard title="Comprobantes por WhatsApp" icon={ReceiptText} enabled={!!saved?.enabled}
      description="Registra solo los pagos que calzan exacto, a la cuenta del grupo."
      statusLabel={loadError ? 'Sin datos' : !saved ? 'Consultando…' : saved.enabled ? 'Automático' : 'Solo a mano'}
      onClick={() => setOpen(true)} />
    {open && <SettingDialog label="Pagos por WhatsApp" onClose={() => setOpen(false)}>{content}</SettingDialog>}
  </>;
}
