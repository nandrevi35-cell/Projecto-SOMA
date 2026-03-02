import React from 'react';
import ModuleCard from '@/components/admin/ModuleCard';
import { MODULES, ICON_MAP } from '@/app/admin/groups/[slug]/constants';

interface ConfigTabProps {
    groupConfig: any;
    setSelectedModuleKey: (key: string) => void;
    setShowUnifiedConfig: (show: boolean) => void;
}

export default function ConfigTab({
    groupConfig,
    setSelectedModuleKey,
    setShowUnifiedConfig
}: ConfigTabProps) {
    const UNIFIED_MODULES = ['fees', 'agasajo', 'adminFee'];
    const isUnifiedEnabled = UNIFIED_MODULES.some(k => groupConfig[k]?.enabled);

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Unified Financial Hub Card */}
            <ModuleCard
                title="Gestión de Aportes"
                description="Centraliza la configuración de Ahorros, Agasajos y Gastos Administrativos."
                icon={ICON_MAP.PiggyBank}
                enabled={isUnifiedEnabled}
                onClick={() => setShowUnifiedConfig(true)}
            />

            {/* Other Modules */}
            {Object.entries(MODULES).map(([key, mod]) => {
                if (UNIFIED_MODULES.includes(key)) return null;
                return (
                    <ModuleCard
                        key={key}
                        title={mod.title}
                        description={mod.description}
                        icon={mod.icon}
                        enabled={groupConfig[key]?.enabled || false}
                        onClick={() => setSelectedModuleKey(key)}
                    />
                );
            })}
        </div>
    );
}
