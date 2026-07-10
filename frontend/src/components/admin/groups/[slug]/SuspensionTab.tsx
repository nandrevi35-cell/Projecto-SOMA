"use client";

import React, { useEffect, useMemo, useState } from 'react';
import {
    UserMinus, UserCheck, Search, ChevronRight, Wallet, Gift, Briefcase,
    Landmark, Percent, AlertTriangle, PiggyBank, ShieldAlert, Trash2, ArrowLeftRight, History, Undo2, CheckCircle2
} from 'lucide-react';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { calculateFine } from '@/utils/financialUtils';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';

interface SuspensionTabProps {
    groupId: string;
    members: Member[];
    fees: Fee[];
    loans: any[];
    groupConfig: any;
    currentTime: Date;
    getAvatarColor: (firstName: string, lastName: string) => string;
    handleSetMemberSuspension: (memberId: string, suspended: boolean, reason?: string) => Promise<{ success: boolean }>;
    handleDeletePendingFees: (memberId: string) => Promise<{ success: boolean }>;
    handleWaiveLoanInterest: (loanId: string) => Promise<{ success: boolean }>;
    handleSettleMemberSavings: (memberId: string) => Promise<{ success: boolean; applied?: number }>;
    handleUndoMemberAction: (memberId: string, actionId: string) => Promise<{ success: boolean }>;
}

interface MemberAction {
    id: string;
    action_type: 'delete_pending_fees' | 'waive_interest' | 'settle_savings';
    performed_by: string | null;
    performed_at: string;
    undone_at: string | null;
}

const ACTION_LABELS: Record<string, string> = {
    delete_pending_fees: 'Eliminó aportes pendientes',
    waive_interest: 'Condonó interés de préstamo',
    settle_savings: 'Liquidó con ahorro',
};

const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const displayName = (m: Member) =>
    `${m.last_name || ''} ${m.second_last_name || ''} ${m.first_name || ''} ${m.middle_name || ''}`
        .replace(/\s+/g, ' ').trim().toLowerCase();

function useMemberSuspensionSummary(member: Member | null, fees: Fee[], loans: any[], groupConfig: any, currentTime: Date) {
    return useMemo(() => {
        if (!member) return null;

        const memberFees = fees.filter(f => f.user_id === member.id);
        const memberLoans = loans.filter((l: any) => l.user_id === member.id);

        const result = {
            fee: { pending: 0, pendingCount: 0, favor: 0 },
            agasajo: { pending: 0, pendingCount: 0, favor: 0 },
            adminFee: { pending: 0, pendingCount: 0 },
            loanCapital: { pending: 0, pendingCount: 0 },
            loanInterest: { pending: 0, pendingCount: 0 },
            fines: { pending: 0, pendingCount: 0 },
        };
        const loanInterestByLoan: Record<string, number> = {};

        for (const f of memberFees) {
            const amount = Number(f.amount);
            const paidAmount = Number(f.paid_amount || (f.status === 'paid' ? f.amount : 0));

            // A favor: lo ya efectivamente pagado (el ahorro/agasajo acumulado del socio)
            if (f.type === 'fee' && paidAmount > 0) result.fee.favor += paidAmount;
            if (f.type === 'agasajo' && paidAmount > 0) result.agasajo.favor += paidAmount;

            if (f.status === 'paid') continue;

            const remainingBase = amount - Number(f.paid_amount || 0);
            const isOverdue = new Date(f.due_date) < currentTime;

            if (f.type === 'loan_payment') {
                const loanId = f.notes?.match(/Préstamo\s+([a-f0-9-]+)/i)?.[1];
                const associatedLoan = loanId
                    ? memberLoans.find((l: any) => l.id === loanId)
                    : memberLoans.find((l: any) => l.status === 'active' || l.status === 'approved');

                let capitalPortion = remainingBase;
                let interestPortion = 0;
                let fineBase = remainingBase;

                // Una cuota con interest_waived ya tiene `amount` reescrito a solo-capital
                // (ver LoansService.waiveLoanInterest) -- lo que queda pendiente es 100%
                // capital, no hay que volver a partirlo con el interés teórico del préstamo.
                if (!f.interest_waived && associatedLoan && Number(associatedLoan.term_months) > 0) {
                    const capitalPerMonth = Number(associatedLoan.amount) / Number(associatedLoan.term_months);
                    const interestPerMonth = Number(associatedLoan.amount) * (Number(associatedLoan.interest_rate) / 100);
                    const totalPerMonth = capitalPerMonth + interestPerMonth;
                    if (totalPerMonth > 0) {
                        capitalPortion = remainingBase * (capitalPerMonth / totalPerMonth);
                        interestPortion = remainingBase * (interestPerMonth / totalPerMonth);
                        fineBase = interestPerMonth;
                    }
                }

                result.loanCapital.pending += capitalPortion;
                if (capitalPortion > 0) result.loanCapital.pendingCount += 1;
                result.loanInterest.pending += interestPortion;
                if (interestPortion > 0) result.loanInterest.pendingCount += 1;
                if (associatedLoan && interestPortion > 0) {
                    loanInterestByLoan[associatedLoan.id] = (loanInterestByLoan[associatedLoan.id] || 0) + interestPortion;
                }

                if (isOverdue) {
                    const fine = calculateFine(fineBase, new Date(f.due_date), f.type, groupConfig, currentTime);
                    if (fine > 0) {
                        result.fines.pending += fine;
                        result.fines.pendingCount += 1;
                    }
                }
                continue;
            }

            if (f.type === 'fee') {
                result.fee.pending += remainingBase;
                result.fee.pendingCount += 1;
            } else if (f.type === 'agasajo') {
                result.agasajo.pending += remainingBase;
                result.agasajo.pendingCount += 1;
            } else if (f.type === 'adminFee') {
                result.adminFee.pending += remainingBase;
                result.adminFee.pendingCount += 1;
            }

            if (isOverdue && f.type !== 'adminFee') {
                const fine = calculateFine(amount, new Date(f.due_date), f.type, groupConfig, currentTime);
                if (fine > 0) {
                    result.fines.pending += fine;
                    result.fines.pendingCount += 1;
                }
            }
        }

        const totalPending = result.fee.pending + result.agasajo.pending + result.adminFee.pending
            + result.loanCapital.pending + result.loanInterest.pending + result.fines.pending;
        const totalFavor = result.fee.favor + result.agasajo.favor;

        const loansWithPendingInterest = memberLoans
            .filter((l: any) => (l.status === 'active' || l.status === 'approved') && loanInterestByLoan[l.id] > 0)
            .map((l: any) => ({ ...l, pendingInterest: loanInterestByLoan[l.id] }));

        return { ...result, totalPending, totalFavor, net: totalFavor - totalPending, loansWithPendingInterest };
    }, [member, fees, loans, groupConfig, currentTime]);
}

export default function SuspensionTab({
    groupId, members, fees, loans, groupConfig, currentTime, getAvatarColor, handleSetMemberSuspension, handleDeletePendingFees, handleWaiveLoanInterest, handleSettleMemberSavings, handleUndoMemberAction
}: SuspensionTabProps) {
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [confirmAction, setConfirmAction] = useState<'suspend' | 'reactivate' | 'delete-fees' | 'settle-savings' | null>(null);
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);
    const [waivingLoanId, setWaivingLoanId] = useState<string | null>(null);
    const [confirmWaiveLoanId, setConfirmWaiveLoanId] = useState<string | null>(null);
    const [actions, setActions] = useState<MemberAction[]>([]);
    const [loadingActions, setLoadingActions] = useState(false);
    const [confirmUndoActionId, setConfirmUndoActionId] = useState<string | null>(null);
    const [undoingActionId, setUndoingActionId] = useState<string | null>(null);

    const filteredMembers = useMemo(() => {
        const q = search.trim().toLowerCase();
        const sorted = [...members].sort((a, b) => displayName(a).localeCompare(displayName(b)));
        if (!q) return sorted;
        return sorted.filter(m => displayName(m).includes(q) || (m.cedula || '').includes(q));
    }, [members, search]);

    const selectedMember = members.find(m => m.id === selectedId) || null;
    const summary = useMemberSuspensionSummary(selectedMember, fees, loans, groupConfig, currentTime);
    const isSuspended = selectedMember?.status === 'suspended';

    const fetchActions = async (memberId: string) => {
        setLoadingActions(true);
        try {
            const res = await fetch(`/api/admin/charges/group/${groupId}/member/${memberId}/actions`);
            const data = await res.json();
            setActions(Array.isArray(data) ? data : []);
        } catch (e) {
            console.error('Error cargando historial de acciones:', e);
            setActions([]);
        } finally {
            setLoadingActions(false);
        }
    };

    useEffect(() => {
        if (selectedMember) fetchActions(selectedMember.id);
        else setActions([]);
    }, [selectedMember?.id]);

    const handleConfirm = async () => {
        if (!selectedMember || !confirmAction) return;
        setSaving(true);
        const res = confirmAction === 'delete-fees'
            ? await handleDeletePendingFees(selectedMember.id)
            : confirmAction === 'settle-savings'
                ? await handleSettleMemberSavings(selectedMember.id)
                : await handleSetMemberSuspension(selectedMember.id, confirmAction === 'suspend', reason.trim() || undefined);
        setSaving(false);
        if (res.success) {
            setConfirmAction(null);
            setReason('');
            if (confirmAction === 'delete-fees' || confirmAction === 'settle-savings') fetchActions(selectedMember.id);
        }
    };

    const handleConfirmWaive = async () => {
        if (!confirmWaiveLoanId || !selectedMember) return;
        setWaivingLoanId(confirmWaiveLoanId);
        const res = await handleWaiveLoanInterest(confirmWaiveLoanId);
        setWaivingLoanId(null);
        setConfirmWaiveLoanId(null);
        if (res.success) fetchActions(selectedMember.id);
    };

    const handleConfirmUndo = async () => {
        if (!confirmUndoActionId || !selectedMember) return;
        setUndoingActionId(confirmUndoActionId);
        const res = await handleUndoMemberAction(selectedMember.id, confirmUndoActionId);
        setUndoingActionId(null);
        setConfirmUndoActionId(null);
        if (res.success) fetchActions(selectedMember.id);
    };

    const Card = ({ icon: Icon, label, value, count, tone }: { icon: any; label: string; value: number; count?: number; tone: 'debt' | 'favor' | 'fine' }) => {
        const styles = {
            debt: { bg: 'bg-white', border: 'border-slate-200', iconBg: 'bg-slate-100', iconText: 'text-slate-500', valueText: 'text-slate-800' },
            fine: { bg: 'bg-rose-50/60', border: 'border-rose-100', iconBg: 'bg-rose-100', iconText: 'text-rose-500', valueText: 'text-rose-700' },
            favor: { bg: 'bg-emerald-50/60', border: 'border-emerald-100', iconBg: 'bg-emerald-100', iconText: 'text-emerald-600', valueText: 'text-emerald-700' },
        }[tone];
        return (
            <div className={`${styles.bg} rounded-2xl border ${styles.border} p-4`}>
                <div className="flex items-center gap-2.5 mb-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${styles.iconBg}`}>
                        <Icon className={`w-4 h-4 ${styles.iconText}`} />
                    </div>
                    <span className="text-[11px] font-black uppercase tracking-widest text-slate-500 leading-tight">{label}</span>
                </div>
                <span className={`text-xl font-black tracking-tight ${styles.valueText}`}>{fmt(value)}</span>
                {typeof count === 'number' && count > 0 && (
                    <p className="text-[10px] font-semibold text-slate-400 mt-1">{count} cargo{count !== 1 ? 's' : ''} pendiente{count !== 1 ? 's' : ''}</p>
                )}
            </div>
        );
    };

    return (
        <div className="animate-in fade-in duration-500 max-w-7xl mx-auto pb-8">
            <div className="mb-6">
                <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                    <UserMinus className="w-8 h-8 text-rose-600" />
                    Suspensión de Socios
                </h2>
                <p className="text-slate-500 font-medium mt-1">
                    Revisa deudas y ahorros de un socio antes de suspenderlo. Un socio suspendido deja de recibir cuotas nuevas y notificaciones automáticas, sin perder su historial.
                </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5">
                {/* Member picker */}
                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col max-h-[70vh]">
                    <div className="p-3 border-b border-slate-100 bg-slate-50">
                        <div className="relative">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                placeholder="Buscar socio..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 focus:border-emerald-500 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none transition-all placeholder:text-slate-400"
                            />
                        </div>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2 space-y-1">
                        {filteredMembers.map(m => {
                            const suspended = m.status === 'suspended';
                            return (
                                <button
                                    key={m.id}
                                    onClick={() => setSelectedId(m.id)}
                                    className={`w-full px-3 py-2.5 flex items-center gap-3 rounded-xl transition-all text-left border ${selectedId === m.id ? 'bg-emerald-50 border-emerald-200' : 'border-transparent hover:bg-slate-50 hover:border-slate-200'}`}
                                >
                                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-xs font-black border ${getAvatarColor(m.first_name, m.last_name)}`}>
                                        {(m.first_name?.[0] || '').toUpperCase()}{(m.last_name?.[0] || '').toUpperCase()}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-bold text-slate-700 capitalize truncate">{displayName(m)}</p>
                                        {suspended && (
                                            <span className="text-[10px] font-black uppercase tracking-widest text-rose-500">Suspendido</span>
                                        )}
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                                </button>
                            );
                        })}
                        {filteredMembers.length === 0 && (
                            <p className="text-center text-sm text-slate-400 py-6">Sin resultados</p>
                        )}
                    </div>
                </div>

                {/* Detail panel */}
                {!selectedMember || !summary ? (
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm flex items-center justify-center p-16 text-center">
                        <div>
                            <UserMinus className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                            <p className="text-slate-500 font-semibold">Selecciona un socio para ver su detalle.</p>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-5">
                        <div className={`rounded-3xl border shadow-sm p-5 flex items-center justify-between ${isSuspended ? 'bg-rose-50/60 border-rose-200' : 'bg-white border-slate-200'}`}>
                            <div className="flex items-center gap-4">
                                <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-sm font-black border ${getAvatarColor(selectedMember.first_name, selectedMember.last_name)}`}>
                                    {(selectedMember.first_name?.[0] || '').toUpperCase()}{(selectedMember.last_name?.[0] || '').toUpperCase()}
                                </div>
                                <div>
                                    <p className="text-lg font-black text-slate-800 capitalize tracking-tight">{displayName(selectedMember)}</p>
                                    {isSuspended ? (
                                        <p className="text-xs font-bold text-rose-600 flex items-center gap-1.5 mt-0.5">
                                            <ShieldAlert className="w-3.5 h-3.5" />
                                            Suspendido {selectedMember.suspended_at ? `desde ${new Date(selectedMember.suspended_at).toLocaleDateString('es-ES')}` : ''}
                                            {selectedMember.suspended_reason ? ` — ${selectedMember.suspended_reason}` : ''}
                                        </p>
                                    ) : (
                                        <p className="text-xs font-bold text-emerald-600 flex items-center gap-1.5 mt-0.5">
                                            <UserCheck className="w-3.5 h-3.5" />
                                            Activo
                                        </p>
                                    )}
                                </div>
                            </div>
                            {!isSuspended && confirmAction === 'suspend' ? (
                                <div className="flex items-center gap-2">
                                    <input
                                        type="text"
                                        placeholder="Motivo (opcional)"
                                        value={reason}
                                        onChange={(e) => setReason(e.target.value)}
                                        className="w-56 px-3 py-2.5 bg-white border border-slate-200 focus:border-rose-400 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none"
                                        autoFocus
                                    />
                                    <button
                                        onClick={() => setConfirmAction(null)}
                                        className="px-3 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 transition-all"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        onClick={handleConfirm}
                                        disabled={saving}
                                        className="px-4 py-2.5 rounded-xl text-sm font-black bg-rose-600 hover:bg-rose-700 text-white transition-all disabled:opacity-50"
                                    >
                                        Confirmar
                                    </button>
                                </div>
                            ) : (
                                <button
                                    onClick={() => isSuspended ? setConfirmAction('reactivate') : setConfirmAction('suspend')}
                                    className={`px-4 py-2.5 rounded-xl text-sm font-black transition-all ${isSuspended ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-rose-600 hover:bg-rose-700 text-white'}`}
                                >
                                    {isSuspended ? 'Reactivar socio' : 'Suspender socio'}
                                </button>
                            )}
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="text-xs font-black uppercase tracking-widest text-slate-400">Valores Pendientes</h3>
                                {summary.fee.pendingCount > 0 && (
                                    <button
                                        onClick={() => setConfirmAction('delete-fees')}
                                        className="flex items-center gap-1.5 text-[11px] font-bold text-rose-600 hover:text-rose-700 transition-colors"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        Eliminar aportes pendientes
                                    </button>
                                )}
                            </div>
                            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                                <Card icon={Wallet} label="Aportes" value={summary.fee.pending} count={summary.fee.pendingCount} tone="debt" />
                                <Card icon={Gift} label="Agasajo" value={summary.agasajo.pending} count={summary.agasajo.pendingCount} tone="debt" />
                                <Card icon={Briefcase} label="Administrativo" value={summary.adminFee.pending} count={summary.adminFee.pendingCount} tone="debt" />
                                <Card icon={Landmark} label="Capital Préstamos" value={summary.loanCapital.pending} count={summary.loanCapital.pendingCount} tone="debt" />
                                <Card icon={Percent} label="Interés Préstamos" value={summary.loanInterest.pending} count={summary.loanInterest.pendingCount} tone="debt" />
                                <Card icon={AlertTriangle} label="Multas" value={summary.fines.pending} count={summary.fines.pendingCount} tone="fine" />
                            </div>
                        </div>

                        {summary.loansWithPendingInterest.length > 0 && (
                            <div>
                                <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Préstamos Activos — Condonar Interés</h3>
                                <div className="space-y-2">
                                    {summary.loansWithPendingInterest.map((loan: any) => (
                                        <div key={loan.id} className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
                                            <div>
                                                <p className="text-sm font-black text-slate-700">Préstamo #{loan.id.split('-')[0]}</p>
                                                <p className="text-xs font-semibold text-slate-400 mt-0.5">
                                                    Capital {fmt(Number(loan.amount))} · Interés pendiente {fmt(loan.pendingInterest)}
                                                </p>
                                            </div>
                                            <button
                                                onClick={() => setConfirmWaiveLoanId(loan.id)}
                                                disabled={waivingLoanId === loan.id}
                                                className="px-3.5 py-2 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-600 text-white transition-all disabled:opacity-50"
                                            >
                                                Condonar interés
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div>
                            <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Valores A Favor</h3>
                            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                                <Card icon={PiggyBank} label="Aportes Ahorrados" value={summary.fee.favor} tone="favor" />
                                <Card icon={Gift} label="Agasajo Pagado" value={summary.agasajo.favor} tone="favor" />
                            </div>
                        </div>

                        <div className="bg-slate-900 rounded-2xl p-5 flex items-center justify-between gap-4">
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Neto (A favor − Pendiente)</p>
                                <p className={`text-2xl font-black tracking-tighter mt-1 ${summary.net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                    {summary.net >= 0 ? '+' : ''}{fmt(summary.net)}
                                </p>
                                <p className="text-xs text-slate-400 max-w-[280px] mt-1.5">
                                    {summary.net >= 0
                                        ? 'Si se liquida hoy, correspondería devolver este saldo al socio.'
                                        : 'Si se liquida hoy, el socio aún tendría este saldo pendiente.'}
                                </p>
                            </div>
                            {summary.fee.favor + summary.agasajo.favor > 0 && summary.totalPending > 0 && (
                                <button
                                    onClick={() => setConfirmAction('settle-savings')}
                                    className="shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-600 text-white transition-all"
                                >
                                    <ArrowLeftRight className="w-4 h-4" />
                                    Liquidar con ahorro
                                </button>
                            )}
                        </div>

                        <div>
                            <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3 flex items-center gap-1.5">
                                <History className="w-3.5 h-3.5" />
                                Historial Reciente
                            </h3>
                            {loadingActions ? (
                                <p className="text-sm text-slate-400">Cargando...</p>
                            ) : actions.length === 0 ? (
                                <p className="text-sm text-slate-400">Sin acciones registradas para este socio.</p>
                            ) : (
                                <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                                    {actions.map(a => (
                                        <div key={a.id} className="p-3.5 flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-slate-700">{ACTION_LABELS[a.action_type] || a.action_type}</p>
                                                <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                                                    {new Date(a.performed_at).toLocaleString('es-ES')}
                                                </p>
                                            </div>
                                            {a.undone_at ? (
                                                <span className="shrink-0 flex items-center gap-1.5 text-[11px] font-black text-slate-400 uppercase tracking-widest">
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    Deshecha
                                                </span>
                                            ) : (
                                                <button
                                                    onClick={() => setConfirmUndoActionId(a.id)}
                                                    disabled={undoingActionId === a.id}
                                                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black text-slate-600 hover:bg-slate-100 border border-slate-200 transition-all disabled:opacity-50"
                                                >
                                                    <Undo2 className="w-3.5 h-3.5" />
                                                    Deshacer
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <ConfirmationModal
                isOpen={confirmAction === 'reactivate'}
                onClose={() => setConfirmAction(null)}
                onConfirm={handleConfirm}
                title="¿Reactivar socio?"
                message={`${selectedMember ? displayName(selectedMember) : 'Este socio'} volverá a recibir cuotas y notificaciones normalmente.`}
                type="success"
                confirmText="Reactivar"
                loading={saving}
            />

            <ConfirmationModal
                isOpen={confirmAction === 'delete-fees'}
                onClose={() => setConfirmAction(null)}
                onConfirm={handleConfirm}
                title="¿Eliminar aportes pendientes?"
                message={`Se eliminarán ${summary?.fee.pendingCount || 0} aporte(s) pendiente(s) de ${selectedMember ? displayName(selectedMember) : 'este socio'} (${fmt(summary?.fee.pending || 0)}). Los aportes que ya tengan un pago aplicado no se eliminarán. Podrás deshacer esta acción después desde el Historial Reciente, mientras nada más los toque.`}
                type="danger"
                confirmText="Eliminar"
                loading={saving}
            />

            <ConfirmationModal
                isOpen={!!confirmWaiveLoanId}
                onClose={() => setConfirmWaiveLoanId(null)}
                onConfirm={handleConfirmWaive}
                title="¿Condonar interés del préstamo?"
                message="Las cuotas pendientes de este préstamo dejarán de facturar interés -- solo se seguirá cobrando el capital. Podrás deshacer esta acción después desde el Historial Reciente, mientras nada más las toque."
                type="danger"
                confirmText="Condonar"
                loading={!!waivingLoanId}
            />

            <ConfirmationModal
                isOpen={confirmAction === 'settle-savings'}
                onClose={() => setConfirmAction(null)}
                onConfirm={handleConfirm}
                title="¿Liquidar deudas con el ahorro?"
                message={`Se usarán ${fmt(Math.min(summary?.totalFavor || 0, summary?.totalPending || 0))} del ahorro ya cobrado de ${selectedMember ? displayName(selectedMember) : 'este socio'} para saldar sus deudas pendientes (de más antigua a más nueva). Esto puede reabrir como pendiente alguna cuota de aporte ya pagada de un mes anterior -- ese es el comportamiento esperado. ${(summary?.net || 0) < 0 ? 'Aun así quedará un saldo pendiente que no se toca.' : (summary?.net || 0) > 0 ? 'El sobrante queda como saldo a favor a devolver al socio (no se transfiere automáticamente).' : ''} Podrás deshacer esta acción después desde el Historial Reciente, mientras nada más toque estos cargos.`}
                type="danger"
                confirmText="Liquidar"
                loading={saving}
            />

            <ConfirmationModal
                isOpen={!!confirmUndoActionId}
                onClose={() => setConfirmUndoActionId(null)}
                onConfirm={handleConfirmUndo}
                title="¿Deshacer esta acción?"
                message="Se revertirá exactamente al estado previo. Si algo cambió sobre los cargos involucrados desde entonces (ej. un pago nuevo), el sistema rechazará el deshacer y no modificará nada."
                type="danger"
                confirmText="Deshacer"
                loading={!!undoingActionId}
            />
        </div>
    );
}
