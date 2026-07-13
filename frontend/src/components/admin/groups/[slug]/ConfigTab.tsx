import React from 'react';
import ModuleCard from '@/components/admin/ModuleCard';
import { MODULES } from '@/app/admin/groups/[slug]/constants';

interface ConfigTabProps {
    groupConfig: any;
    setSelectedModuleKey: (key: string) => void;
    setShowUnifiedConfig: (show: boolean) => void;
}

// Una sola puerta a configuración: cada módulo muestra su estado, pero todos abren el
// mismo UnifiedConfigModal (que ahora incluye Préstamos y Actividad Extra). Antes esos
// dos abrían un ModuleConfigModal separado -- ver auditoría de consolidación.
export default function ConfigTab({
    groupConfig,
    setShowUnifiedConfig
}: ConfigTabProps) {
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {Object.entries(MODULES).map(([key, mod]) => (
                <ModuleCard
                    key={key}
                    title={mod.title}
                    description={mod.description}
                    icon={mod.icon}
                    enabled={groupConfig[key]?.enabled || false}
                    onClick={() => setShowUnifiedConfig(true)}
                />
            ))}
        </div>
    );
}
