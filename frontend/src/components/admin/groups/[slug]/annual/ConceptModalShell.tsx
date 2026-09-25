import React from 'react';
import { X } from 'lucide-react';

interface ConceptModalShellProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    icon: React.ReactNode;
    /** Barra de botones de acción del concepto (Generar cuotas, Solicitar préstamo, etc.) */
    actions?: React.ReactNode;
    children: React.ReactNode;
}

// Carcasa modal común para las vistas anuales por concepto. Sigue el patrón visual de
// los modales inline previos de LoansTab/ExtraActivityTab (overlay + panel redondeado).
export default function ConceptModalShell({ isOpen, onClose, title, subtitle, icon, actions, children }: ConceptModalShellProps) {
    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-0 backdrop-blur-sm sm:p-8"
            onClick={onClose}
        >
            <div
                className="my-0 min-h-dvh w-full max-w-7xl border border-slate-200 bg-white shadow-2xl sm:my-auto sm:min-h-0 sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="relative flex flex-col justify-between gap-4 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-6">
                    <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
                            {icon}
                        </div>
                        <div className="min-w-0 pr-9 sm:pr-0">
                            <h2 className="text-xl font-black text-slate-800 tracking-tight">{title}</h2>
                            {subtitle && <p className="text-xs font-medium text-slate-400 mt-0.5">{subtitle}</p>}
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pr-9 sm:pr-10">
                        {actions}
                    </div>
                    <button onClick={onClose} aria-label="Cerrar" className="absolute right-3 top-3 rounded-xl p-2.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 sm:right-5 sm:top-5"><X className="h-5 w-5" /></button>
                </div>

                {/* Body */}
                <div className="min-w-0 p-4 sm:p-6">
                    {children}
                </div>
            </div>
        </div>
    );
}
