import React from 'react';
import ConfigurationHistory from './ConfigurationHistory';
import ReceiptAutomationSettings from './ReceiptAutomationSettings';
import ModuleCard from '@/components/admin/ModuleCard';
import { MODULES } from '@/app/admin/groups/[slug]/constants';

interface ConfigTabProps {
    groupConfig: any;
    groupId: string;
    groupSlug: string;
    onRefresh?: () => void;
    setSelectedModuleKey: (key: string) => void;
    setShowUnifiedConfig: (show: boolean) => void;
}

// Una sola puerta a configuración: cada módulo muestra su estado, pero todos abren el
// mismo UnifiedConfigModal (que ahora incluye Préstamos y Actividad Extra). Antes esos
// dos abrían un ModuleConfigModal separado -- ver auditoría de consolidación.
export default function ConfigTab({
    groupConfig, groupId, groupSlug, onRefresh,
    setShowUnifiedConfig, setSelectedModuleKey
}: ConfigTabProps) {
    return (
        <div className="space-y-6">
        <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-5 py-3 text-sm font-medium text-emerald-900">Los cambios de reglas se aplican a nuevos cargos.</div>
        <ReceiptAutomationSettings groupId={groupId} groupSlug={groupSlug} onSaved={onRefresh} />
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="font-bold text-slate-900">Reglas del ciclo anual</h3>
            <dl className="mt-3 grid gap-3 text-sm text-slate-600 sm:grid-cols-3">
                <div><dt>Cumplimiento para reparto</dt><dd className="font-bold text-slate-900">65 % del interés atribuido</dd></div>
                <div><dt>Adicional del reparto</dt><dd className="font-bold text-slate-900">10 % de la cuota base de interés</dd></div>
                <div><dt>Interés de suspendidos</dt><dd className="font-bold text-slate-900">50 % retenido</dd></div>
            </dl>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {Object.entries(MODULES).map(([key, mod]) => (
                <ModuleCard
                    key={key}
                    title={mod.title}
                    description={mod.description}
                    icon={mod.icon}
                    enabled={groupConfig[key]?.enabled || false}
                    onClick={() => { setSelectedModuleKey(key); setShowUnifiedConfig(true); }}
                />
            ))}
        </div>
        <ConfigurationHistory key={groupSlug} groupSlug={groupSlug} revision={JSON.stringify(groupConfig)} />
        </div>
    );
}
