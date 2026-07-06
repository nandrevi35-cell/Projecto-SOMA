'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, Users, FileText, MessageCircle, ChevronRight, CheckCircle2 } from 'lucide-react';
import { Fee, Member } from '@/app/admin/groups/[slug]/types';
import MemberPaymentPanel from './MemberPaymentPanel';
import VoucherHistory from './VoucherHistory';

interface PendingReceiptSummary {
    userId: string;
    intakeId: string;
    confidenceScore: number | null;
    parsedAmount: number | null;
    receiptType: string | null;
}

interface RevisarPagosModalProps {
    isOpen: boolean;
    onClose: () => void;
    groupId?: string;
    members: Member[];
    fees: Fee[];
    groupConfig: any;
    currentTime: Date;
    loans?: any[];
    getAvatarColor: (first: string, last: string) => string;
    onPaymentComplete?: () => void;
    voucherRefreshTrigger: number;
}

// Reemplaza los antiguos botones separados "Realizar Pago" e "Historial": un solo lugar
// para ver el roster completo del grupo (pagado/pendiente), los comprobantes de
// WhatsApp que el sistema automático ya detectó y matcheó (listos para confirmar sin
// subir la foto a mano), y el historial completo de comprobantes ya registrados.
export default function RevisarPagosModal({
    isOpen,
    onClose,
    groupId,
    members,
    fees,
    groupConfig,
    currentTime,
    loans = [],
    getAvatarColor,
    onPaymentComplete,
    voucherRefreshTrigger,
}: RevisarPagosModalProps) {
    const [activeTab, setActiveTab] = useState<'miembros' | 'historial'>('miembros');
    const [pendingReceipts, setPendingReceipts] = useState<PendingReceiptSummary[]>([]);
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
    const [refreshTick, setRefreshTick] = useState(0);

    const currentPeriod = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;

    const getMemberFullName = (member: Member) => {
        return `${member.last_name || ''} ${member.second_last_name || ''} ${member.first_name || ''} ${member.middle_name || ''}`.replace(/\s+/g, ' ').trim();
    };

    const getMemberInitials = (member: Member) => {
        return `${(member.last_name || '?')[0]}${(member.first_name || '?')[0]}`.toUpperCase();
    };

    useEffect(() => {
        if (!isOpen || !groupId) return;
        let cancelled = false;
        fetch(`/api/admin/receipt-review/pending-for-group/${groupId}`, { cache: 'no-store' })
            .then(res => (res.ok ? res.json() : []))
            .then(data => { if (!cancelled) setPendingReceipts(Array.isArray(data) ? data : []); })
            .catch(() => { if (!cancelled) setPendingReceipts([]); });
        return () => { cancelled = true; };
    }, [isOpen, groupId, refreshTick]);

    // Roster completo del grupo (a diferencia de la tabla de "pendientes" de PagosTab,
    // acá aparecen TODOS los miembros, incluidos los ya pagados este período).
    const roster = useMemo(() => {
        const sorted = [...members].sort((a, b) => {
            const nameA = getMemberFullName(a).toLowerCase();
            const nameB = getMemberFullName(b).toLowerCase();
            return nameA.localeCompare(nameB);
        });

        return sorted.map(member => {
            const memberCharges = fees.filter(f => f.user_id === member.id && f.period === currentPeriod);
            const isPaid = memberCharges.length === 0 || memberCharges.every(f => f.status === 'paid');
            const pendingReceipt = pendingReceipts.find(p => p.userId === member.id) || null;

            return { member, isPaid, pendingReceipt };
        });
    }, [members, fees, currentPeriod, pendingReceipts]);

    const handlePanelClose = () => {
        setSelectedMemberId(null);
    };

    const handlePanelPaymentComplete = () => {
        setSelectedMemberId(null);
        setRefreshTick(t => t + 1);
        if (onPaymentComplete) onPaymentComplete();
    };

    if (!isOpen) return null;

    return (
        <>
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div
                className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="p-6 border-b border-slate-100 flex items-center justify-between shrink-0">
                    <div>
                        <h2 className="text-xl font-black text-slate-900">Revisar Pagos</h2>
                        <p className="text-sm text-slate-500 font-medium">Roster del grupo, comprobantes de WhatsApp e historial</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-xl transition-colors">
                        <X className="w-5 h-5 text-slate-400" />
                    </button>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-slate-100 shrink-0">
                    <button
                        onClick={() => setActiveTab('miembros')}
                        className={`flex items-center gap-2 px-6 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'miembros' ? 'border-emerald-500 text-emerald-700' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                    >
                        <Users className="w-4 h-4" /> Miembros
                    </button>
                    <button
                        onClick={() => setActiveTab('historial')}
                        className={`flex items-center gap-2 px-6 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'historial' ? 'border-emerald-500 text-emerald-700' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                    >
                        <FileText className="w-4 h-4" /> Historial
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto">
                    {activeTab === 'miembros' ? (
                        <div className="divide-y divide-slate-50">
                            {roster.map(({ member, isPaid, pendingReceipt }) => (
                                <button
                                    key={member.id}
                                    onClick={() => setSelectedMemberId(member.id)}
                                    className="w-full px-6 py-4 flex items-center gap-4 hover:bg-slate-50/80 transition-all text-left group"
                                >
                                    <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-sm shadow-sm border-2 border-white shrink-0 ${getAvatarColor(member.first_name, member.last_name)}`}>
                                        {getMemberInitials(member)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-base font-bold text-slate-800 truncate">{getMemberFullName(member)}</p>
                                    </div>

                                    {pendingReceipt ? (
                                        <div className="flex items-center gap-1.5 bg-indigo-50 text-indigo-700 border border-indigo-100 px-3 py-1.5 rounded-xl shrink-0">
                                            <MessageCircle className="w-3.5 h-3.5" />
                                            <span className="text-xs font-black uppercase tracking-wider">
                                                Comprobante detectado
                                                {pendingReceipt.parsedAmount !== null && ` · $${pendingReceipt.parsedAmount.toFixed(2)}`}
                                            </span>
                                        </div>
                                    ) : isPaid ? (
                                        <div className="flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border border-emerald-100 px-3 py-1.5 rounded-xl shrink-0">
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            <span className="text-xs font-black uppercase tracking-wider">Pagado</span>
                                        </div>
                                    ) : (
                                        <div className="flex items-center gap-1.5 bg-amber-50 text-amber-700 border border-amber-100 px-3 py-1.5 rounded-xl shrink-0">
                                            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                                            <span className="text-xs font-black uppercase tracking-wider">Pendiente</span>
                                        </div>
                                    )}

                                    <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-emerald-500 transition-colors shrink-0" />
                                </button>
                            ))}
                            {roster.length === 0 && (
                                <div className="py-16 text-center text-slate-400 font-medium">Sin miembros en este grupo.</div>
                            )}
                        </div>
                    ) : (
                        groupId && (
                            <div className="p-6">
                                <VoucherHistory groupId={groupId} refreshTrigger={voucherRefreshTrigger + refreshTick} initialPeriod={currentPeriod} />
                            </div>
                        )
                    )}
                </div>
            </div>
        </div>

        <MemberPaymentPanel
            isOpen={!!selectedMemberId}
            initialMemberId={selectedMemberId || undefined}
            onClose={handlePanelClose}
            onPaymentComplete={handlePanelPaymentComplete}
            fees={fees}
            members={members}
            groupConfig={groupConfig}
            currentTime={currentTime}
            currentPeriod={currentPeriod}
            groupId={groupId}
            loans={loans}
        />
        </>
    );
}
