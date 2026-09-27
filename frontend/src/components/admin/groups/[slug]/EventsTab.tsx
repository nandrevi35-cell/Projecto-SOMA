'use client';

import React, { useEffect, useState } from 'react';
import { Activity, ArrowLeft, Calendar, CheckCircle2, AlertTriangle, ShieldAlert, Trash2, Wallet } from 'lucide-react';

interface GroupEvent {
    id: string;
    type: 'payment_full' | 'payment_partial' | 'receipt_processing_failed' | 'receipt_escalated' | 'admin_alert' | 'voucher_deleted';
    occurredAt: string;
    title: string;
    subtitle: string;
    amount?: number;
}

interface EventsTabProps {
    groupId?: string;
    selectedMonthDate: Date;
    navigateMonth: (direction: 'prev' | 'next') => void;
    refreshTrigger?: number;
}

// Íconos/colores por tipo -- puramente visual, ver backend/src/events/events.service.ts
// para de dónde sale cada tipo (unión de vouchers/notification_logs/voucher_deletions,
// de solo lectura, no toca la lógica de multas/vencimientos en absoluto).
const EVENT_STYLES: Record<GroupEvent['type'], { icon: any; bg: string; text: string; border: string }> = {
    payment_full: { icon: CheckCircle2, bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-100' },
    payment_partial: { icon: Wallet, bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-100' },
    receipt_processing_failed: { icon: AlertTriangle, bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-100' },
    receipt_escalated: { icon: AlertTriangle, bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-100' },
    admin_alert: { icon: ShieldAlert, bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-100' },
    voucher_deleted: { icon: Trash2, bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-200' },
};

export default function EventsTab({ groupId, selectedMonthDate, navigateMonth, refreshTrigger }: EventsTabProps) {
    const [events, setEvents] = useState<GroupEvent[]>([]);
    const [loading, setLoading] = useState(true);

    const period = `${selectedMonthDate.getFullYear()}-${String(selectedMonthDate.getMonth() + 1).padStart(2, '0')}`;

    useEffect(() => {
        if (!groupId) return;
        setLoading(true);
        fetch(`/api/admin/events/group/${groupId}?period=${period}`, { cache: 'no-store' })
            .then(res => (res.ok ? res.json() : []))
            .then(data => setEvents(Array.isArray(data) ? data : []))
            .catch(() => setEvents([]))
            .finally(() => setLoading(false));
    }, [groupId, period, refreshTrigger]);

    const formatTime = (iso: string) => {
        const d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        return d.toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    };

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                    <Activity className="w-8 h-8 text-emerald-600" />
                    Eventos
                </h2>
            </div>
            <p className="text-slate-500 font-medium -mt-4">
                Actividad del sistema de pagos: qué se registró, qué quedó pendiente de revisión, y qué se descartó -- de solo lectura, no cambia nada de lo ya registrado.
            </p>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                    <button
                        onClick={() => navigateMonth('prev')}
                        disabled={selectedMonthDate.getMonth() === 0}
                        aria-label="Mes anterior"
                        className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <h3 className="text-lg font-bold text-slate-800 gap-2 flex items-center capitalize">
                        <Calendar className="w-5 h-5 text-emerald-600" />
                        {selectedMonthDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}
                    </h3>
                    <button
                        onClick={() => navigateMonth('next')}
                        disabled={selectedMonthDate.getMonth() === 11}
                        aria-label="Mes siguiente"
                        className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                        <ArrowLeft className="w-5 h-5 rotate-180" />
                    </button>
                </div>

                <div className="divide-y divide-slate-50">
                    {loading ? (
                        <div className="py-16 text-center text-slate-400 font-medium">Cargando eventos...</div>
                    ) : events.length === 0 ? (
                        <div className="py-24 text-center flex flex-col items-center opacity-30">
                            <Activity className="w-16 h-16 mb-4" />
                            <p className="text-xl font-bold">Sin eventos este mes</p>
                        </div>
                    ) : (
                        events.map((event) => {
                            const style = EVENT_STYLES[event.type] || EVENT_STYLES.voucher_deleted;
                            const Icon = style.icon;
                            return (
                                <div key={event.id} className="p-5 flex items-start gap-4 hover:bg-slate-50/60 transition-all">
                                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${style.bg} ${style.text} ${style.border}`}>
                                        <Icon className="w-5 h-5" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-3">
                                            <p className="font-bold text-slate-800 text-sm">{event.title}</p>
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">
                                                {formatTime(event.occurredAt)}
                                            </span>
                                        </div>
                                        <p className="text-sm text-slate-500 mt-1">{event.subtitle}</p>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
}
