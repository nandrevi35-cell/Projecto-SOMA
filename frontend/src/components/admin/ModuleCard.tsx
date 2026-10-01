import React from 'react';
import { LucideIcon, CheckCircle, XCircle, Settings } from 'lucide-react';

interface ModuleCardProps {
    title: string;
    description: string;
    icon: LucideIcon;
    enabled: boolean;
    onClick: () => void;
    statusLabel?: string;
    actionLabel?: string;
}

export default function ModuleCard({ title, description, icon: Icon, enabled, onClick, statusLabel, actionLabel }: ModuleCardProps) {
    return (
        <div
            role="button"
            tabIndex={0}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick(); } }}
            onClick={onClick}
            className="soma-module-card block group relative transform hover:-translate-y-1 transition-all duration-300 cursor-pointer rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600"
        >
            <div className={`h-full bg-white rounded-3xl border overflow-hidden shadow-sm hover:shadow-xl transition-all relative ${enabled ? 'border-emerald-500/30' : 'border-slate-200 hover:border-slate-300'}`}>
                {/* Card Header Background */}
                <div className={`h-24 relative overflow-hidden ${enabled ? 'bg-gradient-to-r from-emerald-600 to-teal-500' : 'bg-slate-100'}`}>
                    <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
                    <div className={`absolute right-4 top-4 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 backdrop-blur-md ${enabled ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-500'}`}>
                        {enabled ? (
                            <>
                                <CheckCircle className="w-3 h-3" /> {statusLabel || 'Activado'}
                            </>
                        ) : (
                            <>
                                <XCircle className="w-3 h-3" /> {statusLabel || 'Desactivado'}
                            </>
                        )}
                    </div>
                </div>

                {/* Content */}
                <div className="p-6 pt-0 relative">
                    {/* Floating Icon */}
                    <div className={`w-16 h-16 rounded-2xl shadow-lg flex items-center justify-center -mt-8 mb-4 border-2 border-slate-50 group-hover:scale-110 transition-transform duration-300 ${enabled ? 'bg-white text-emerald-600' : 'bg-slate-50 text-slate-400'}`}>
                        <Icon className="w-8 h-8" />
                    </div>

                    <h3 className={`text-xl font-bold mb-2 transition-colors ${enabled ? 'text-slate-800 group-hover:text-emerald-700' : 'text-slate-500'}`}>
                        {title}
                    </h3>

                    <p className="text-sm text-slate-500 line-clamp-2 h-10 mb-4">
                        {description}
                    </p>

                    <div className={`mt-4 pt-4 border-t border-slate-50 flex items-center justify-between font-bold text-sm ${enabled ? 'text-emerald-600' : 'text-slate-400'}`}>
                        <span className="sm:hidden">{statusLabel || (enabled ? 'Activado' : 'Desactivado')}</span><span>{actionLabel || 'Configurar'}</span>
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${enabled ? 'bg-emerald-50 group-hover:bg-emerald-600 group-hover:text-white' : 'bg-slate-100 group-hover:bg-slate-200'}`}>
                            <Settings className="w-4 h-4" />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
