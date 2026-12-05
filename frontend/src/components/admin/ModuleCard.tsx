import React from 'react';
import { ArrowRight, LucideIcon } from 'lucide-react';

interface ModuleCardProps {
    title: string;
    description: string;
    icon: LucideIcon;
    enabled: boolean;
    onClick: () => void;
    statusLabel?: string;
    actionLabel?: string;
}

/**
 * Tarjeta de un módulo en Configuración del grupo, con la estética de marca: ícono dorado
 * sobre verde bosque cuando está activo, apagado cuando no; toda la tarjeta abre su ajuste.
 */
export default function ModuleCard({ title, description, icon: Icon, enabled, onClick, statusLabel, actionLabel }: ModuleCardProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="soma-module-card group flex h-full w-full items-center gap-3 rounded-[22px] bg-white p-4 text-left text-[#13251A] shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)] transition hover:-translate-y-0.5 hover:shadow-[0_1px_0_rgba(19,37,26,0.06),0_14px_28px_-14px_rgba(19,37,26,0.35)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E4D2B] sm:flex-col sm:items-stretch sm:rounded-[26px] sm:p-5"
        >
            {/* Celular: una fila (ícono · nombre y estado · flecha). Desde sm: tarjeta con descripción. */}
            <span className="flex shrink-0 items-start justify-between gap-3 sm:w-full">
                <span aria-hidden="true" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl sm:h-12 sm:w-12 ${enabled ? 'bg-[#1E4D2B] text-[#C9A24A]' : 'bg-[#EFEDE6] text-[#8A8F87]'}`}>
                    <Icon className="h-6 w-6" />
                </span>
                <span className={`hidden rounded-full px-2.5 py-1 text-xs font-extrabold sm:inline ${enabled ? 'bg-[#D3E8DA] text-[#174A2D]' : 'bg-[#EFEDE6] text-[#5C605A]'}`}>
                    {statusLabel || (enabled ? 'Activado' : 'Desactivado')}
                </span>
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:gap-1">
                <span className="font-display text-base font-extrabold leading-tight sm:text-lg">{title}</span>
                <span className={`text-xs font-bold sm:hidden ${enabled ? 'text-[#174A2D]' : 'text-[#8A8F87]'}`}>{statusLabel || (enabled ? 'Activado' : 'Desactivado')}</span>
                <span className="hidden text-[13px] leading-snug text-[#4B5A50] sm:block">{description}</span>
            </span>
            <span className="flex shrink-0 items-center justify-between text-sm font-extrabold text-[#1E4D2B] sm:border-t sm:border-[#EEF1EE] sm:pt-3">
                <span className="hidden sm:inline">{actionLabel || 'Configurar'}</span>
                <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EEF4EF] transition group-hover:bg-[#1E4D2B] group-hover:text-[#C9A24A] sm:h-8 sm:w-8">
                    <ArrowRight className="h-4 w-4" />
                </span>
            </span>
        </button>
    );
}
