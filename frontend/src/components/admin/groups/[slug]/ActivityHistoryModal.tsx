import React from 'react';
import { PartyPopper, XCircle, CheckCircle2, Calendar, Pencil, Archive, History as HistoryIcon } from 'lucide-react';
import { ExtraActivity } from './annual/activityTypes';

interface ActivityHistoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    activities: ExtraActivity[];
    onEdit: (activity: ExtraActivity) => void;
    onDelete: (target: { id: string; name: string }) => void;
}

// Extraído de ExtraActivityTab (History Modal). Lista actividades activas y finalizadas
// con inversión/ingresos/ganancia y acciones editar/eliminar (delegadas al padre).
export default function ActivityHistoryModal({ isOpen, onClose, activities, onEdit, onDelete }: ActivityHistoryModalProps) {
    if (!isOpen) return null;

    const activeGroup = activities.filter(a => a.status === 'active');
    const completedGroup = activities.filter(a => a.status !== 'active');

    const renderCard = (activity: ExtraActivity) => {
        const totalRevenue = activity.assignments.reduce((sum, a) => sum + (a.quantity * a.pricePerUnit), 0);
        const profit = totalRevenue - activity.investmentCost;
        const isActive = activity.status === 'active';

        return (
            <div key={activity.id} className={`group rounded-2xl border transition-all hover:shadow-md ${isActive ? 'bg-white border-emerald-200 border-l-4 border-l-emerald-500 shadow-sm' : 'bg-slate-50/80 border-slate-200 opacity-75 hover:opacity-100'}`}>
                <div className="p-5">
                    <div className="flex items-start justify-between mb-3">
                        <div>
                            <h4 className="font-black text-slate-900 text-lg">{activity.name}</h4>
                            <div className="flex items-center gap-2 mt-1">
                                <Calendar className="w-3 h-3 text-slate-400" />
                                <span className="text-[11px] font-bold text-slate-400">
                                    {activity.createdAt.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                                </span>
                                <span className="text-[11px] font-bold text-slate-300">•</span>
                                <span className="text-[11px] font-bold text-indigo-500">{activity.unitLabel}</span>
                                <span className="text-[11px] font-bold text-slate-300">•</span>
                                <span className="text-[11px] font-bold text-slate-400">{activity.termMonths} {activity.termMonths === 1 ? 'mes' : 'meses'} plazo</span>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className={`px-3 py-1 rounded-full text-xs font-black ${isActive ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-slate-100 text-slate-500 border border-slate-200'}`}>
                                {isActive ? 'ACTIVA' : activity.status === 'archived' ? 'ARCHIVADA' : 'COMPLETADA'}
                            </span>
                            {isActive && (
                                <button
                                    onClick={() => { onClose(); onEdit(activity); }}
                                    className="p-2 text-blue-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all"
                                    title="Editar"
                                >
                                    <Pencil className="w-4 h-4" />
                                </button>
                            )}
                            <button
                                disabled={activity.status === 'archived'}
                                onClick={() => onDelete({ id: activity.id, name: activity.name })}
                                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
                                title="Archivar"
                            >
                                <Archive className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-4 gap-3">
                        <div className="bg-slate-50 rounded-lg px-3 py-2">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Inversión</p>
                            <p className="text-sm font-black text-slate-800">${activity.investmentCost.toFixed(2)}</p>
                        </div>
                        <div className="bg-slate-50 rounded-lg px-3 py-2">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Ingresos</p>
                            <p className="text-sm font-black text-indigo-600">${totalRevenue.toFixed(2)}</p>
                        </div>
                        <div className="bg-slate-50 rounded-lg px-3 py-2">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Ganancia</p>
                            <p className={`text-sm font-black ${profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>${profit.toFixed(2)}</p>
                        </div>
                        <div className="bg-slate-50 rounded-lg px-3 py-2">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Miembros</p>
                            <p className="text-sm font-black text-slate-800">{activity.assignments.length}</p>
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="soma-sheet fixed inset-0 bg-black/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-white">
                    <div>
                        <h2 className="text-xl font-black text-slate-900 flex items-center gap-3">
                            <div className="p-2 bg-slate-100 rounded-xl">
                                <HistoryIcon className="w-5 h-5 text-slate-600" />
                            </div>
                            Historial de Actividades
                        </h2>
                        <p className="text-xs font-bold text-slate-400 mt-1 ml-12">{activities.length} actividad{activities.length !== 1 ? 'es' : ''} registrada{activities.length !== 1 ? 's' : ''}</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-xl transition-colors">
                        <XCircle className="w-6 h-6 text-slate-400" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50/50">
                    {activities.length === 0 ? (
                        <div className="text-center py-16">
                            <PartyPopper className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                            <p className="text-slate-400 font-bold">No hay actividades registradas</p>
                        </div>
                    ) : (
                        <>
                            {activeGroup.length > 0 && (
                                <div>
                                    <div className="flex items-center gap-2 mb-3">
                                        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                        <span className="text-[11px] font-black text-emerald-700 uppercase tracking-widest">Actividades Activas</span>
                                        <span className="text-[10px] font-bold text-emerald-500 bg-emerald-50 px-2 py-0.5 rounded-full">{activeGroup.length}</span>
                                    </div>
                                    <div className="space-y-3">{activeGroup.map(a => renderCard(a))}</div>
                                </div>
                            )}

                            {activeGroup.length > 0 && completedGroup.length > 0 && (
                                <div className="flex items-center gap-3">
                                    <div className="flex-1 h-px bg-slate-200" />
                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Finalizadas</span>
                                    <div className="flex-1 h-px bg-slate-200" />
                                </div>
                            )}

                            {completedGroup.length > 0 && (
                                <div>
                                    {activeGroup.length === 0 && (
                                        <div className="flex items-center gap-2 mb-3">
                                            <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                                            <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Actividades Finalizadas</span>
                                            <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{completedGroup.length}</span>
                                        </div>
                                    )}
                                    <div className="space-y-2">{completedGroup.map(a => renderCard(a))}</div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
