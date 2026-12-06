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
                className="animate-in fade-in slide-in-from-bottom-4 duration-300 relative my-0 min-h-dvh w-full max-w-7xl border border-slate-200 bg-white shadow-2xl sm:my-auto sm:min-h-0 sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header: fijo arriba en el celular para que cerrar y las acciones estén siempre a mano. */}
                <div className="sticky top-0 z-20 flex flex-col justify-between gap-3 border-b border-slate-100 bg-white/95 px-4 pb-3 pt-3 backdrop-blur sm:static sm:flex-row sm:items-center sm:gap-4 sm:bg-white sm:p-6 sm:backdrop-blur-none">
                    <div className="relative flex items-center gap-3">
                        <div className="hidden w-11 h-11 rounded-2xl bg-emerald-50 items-center justify-center text-emerald-600 shrink-0 sm:flex">
                            {icon}
                        </div>
                        <div className="min-w-0 flex-1">
                            <h2 className="text-lg font-black leading-tight text-slate-800 tracking-tight sm:text-xl">{title}</h2>
                            {subtitle && <p className="text-xs font-medium text-slate-500 mt-0.5">{subtitle}</p>}
                        </div>
                        <button onClick={onClose} aria-label="Cerrar" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 sm:hidden"><X className="h-5 w-5" /></button>
                    </div>
                    {actions && (
                        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pr-10 [&>button]:min-h-11 [&>button]:shrink-0 sm:[&>button]:min-h-0">
                            {actions}
                        </div>
                    )}
                    <button onClick={onClose} aria-label="Cerrar" className="absolute right-5 top-5 hidden rounded-xl p-2.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 sm:block"><X className="h-5 w-5" /></button>
                </div>

                {/* Body */}
                <div className="min-w-0 p-4 sm:p-6">
                    {children}
                </div>
            </div>
        </div>
    );
}
