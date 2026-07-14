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
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-start justify-center p-4 sm:p-8 overflow-y-auto"
            onClick={onClose}
        >
            <div
                className="bg-white rounded-3xl shadow-2xl w-full max-w-6xl my-auto border border-slate-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
                            {icon}
                        </div>
                        <div>
                            <h2 className="text-xl font-black text-slate-800 tracking-tight">{title}</h2>
                            {subtitle && <p className="text-xs font-medium text-slate-400 mt-0.5">{subtitle}</p>}
                        </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        {actions}
                        <button
                            onClick={onClose}
                            className="p-2.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-all shrink-0"
                            title="Cerrar"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="p-6">
                    {children}
                </div>
            </div>
        </div>
    );
}
