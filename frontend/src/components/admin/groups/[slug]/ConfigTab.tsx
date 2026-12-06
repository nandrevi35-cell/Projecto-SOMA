import React, { useState, type ReactNode } from 'react';
import AnnualPolicySettings from './AnnualPolicySettings';
import ConfigurationHistory from './ConfigurationHistory';
import ModuleCard from '@/components/admin/ModuleCard';
import { MODULES } from '@/app/admin/groups/[slug]/constants';
import { SectionLabel, SettingNote } from './config/brand';

interface ConfigTabProps {
    groupConfig: Record<string, { enabled?: boolean }>;
    groupId: string;
    groupSlug: string;
    onRefresh?: () => void;
    setSelectedModuleKey: (key: string) => void;
    setShowUnifiedConfig: (show: boolean) => void;
    /** Los demás ajustes del grupo (comprobantes, avisos), entre los módulos y el capital. */
    children?: ReactNode;
    /** Tarjeta de Bolsas de capital, junto al historial de configuración. */
    capitalCard?: ReactNode;
}

// Filas completas: hasta 3 tarjetas por fila y la última fila se reparte el ancho (2 tarjetas
// = mitad y mitad, 5 = 3 + 2), así ninguna sección deja un hueco a la derecha.
export const cardGridClass = 'flex flex-wrap gap-3 sm:gap-4 [&>*]:min-w-[260px] [&>*]:flex-1 [&>*]:basis-[calc(33.333%-1rem)]';

// Una sola puerta a configuración: cada módulo muestra su estado, pero todos abren el
// mismo UnifiedConfigModal (que ahora incluye Préstamos y Actividad Extra). Antes esos
// dos abrían un ModuleConfigModal separado -- ver auditoría de consolidación.
export default function ConfigTab({
    groupConfig, groupSlug, onRefresh,
    setShowUnifiedConfig, setSelectedModuleKey, children, capitalCard,
}: ConfigTabProps) {
    const [annualRevision, setAnnualRevision] = useState(0);
    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 text-[#13251A]">
            <section className="flex flex-col gap-3">
                <SectionLabel title="Módulos del grupo" text="Qué cobra el grupo y con qué reglas." />
                <div className={cardGridClass}>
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
                    <AnnualPolicySettings key={groupSlug} groupSlug={groupSlug} onSaved={() => { setAnnualRevision(value => value + 1); onRefresh?.(); }} />
                </div>
                <SettingNote>Cambiar una regla no toca lo que ya se cobró: los cobros registrados conservan sus reglas.</SettingNote>
            </section>
            {children}
            <section className="flex flex-col gap-3">
                <SectionLabel title="Capital y registros" text="Cómo se financian los préstamos y quién cambió cada regla." />
                <div className={cardGridClass}>
                    {capitalCard}
                    <ConfigurationHistory key={groupSlug} groupSlug={groupSlug} revision={`${annualRevision}:${JSON.stringify(groupConfig)}`} />
                </div>
            </section>
        </div>
    );
}
