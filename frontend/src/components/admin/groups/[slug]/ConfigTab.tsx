import React, { useState } from 'react';
import AnnualPolicySettings from './AnnualPolicySettings';
import ConfigurationHistory from './ConfigurationHistory';
import ReceiptAutomationSettings from './ReceiptAutomationSettings';
import ModuleCard from '@/components/admin/ModuleCard';
import { MODULES } from '@/app/admin/groups/[slug]/constants';

interface ConfigTabProps {
    groupConfig: Record<string, { enabled?: boolean }>;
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
    const [annualRevision, setAnnualRevision] = useState(0);
    return (
        <div className="space-y-6">
        <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-5 py-3 text-sm font-medium text-emerald-900">Los cambios de reglas se aplican a nuevos cargos.</div>
        <ReceiptAutomationSettings groupId={groupId} groupSlug={groupSlug} onSaved={onRefresh} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <AnnualPolicySettings key={groupSlug} groupSlug={groupSlug} onSaved={() => { setAnnualRevision(value => value + 1); onRefresh?.(); }} />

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
        <ConfigurationHistory key={groupSlug} groupSlug={groupSlug} revision={`${annualRevision}:${JSON.stringify(groupConfig)}`} />
        </div>
    );
}
