import React, { useMemo } from 'react';
import { Banknote, XCircle, CheckCircle2, Clock, TrendingUp, RefreshCw, Trash2, Calendar, History as HistoryIcon } from 'lucide-react';
import { computeLoanSplit } from '@/utils/financialUtils';
import { formatMemberName } from '@/lib/memberName';

interface LoanHistoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    loans: any[];
    fees: any[];
    members: any[];
    getAvatarColor: (first: string, last: string) => string;
    onRestructure: (loan: any) => void;
    onDelete: (loan: { id: string; memberName: string; amount: number }) => void;
}

// Extraído de LoansTab (History Modal). Lista los préstamos (activos y finalizados) con
// su progreso y acciones de reestructurar/eliminar (delegadas al padre vía callbacks).
export default function LoanHistoryModal({ isOpen, onClose, loans, fees, members, getAvatarColor, onRestructure, onDelete }: LoanHistoryModalProps) {
    const getMemberInitials = (member: any) => {
        if (!member) return '??';
        return `${(member.last_name || '?')[0]}${(member.first_name || '?')[0]}`.toUpperCase();
    };

    const sortedLoans = useMemo(() => {
        const statusOrder: Record<string, number> = { active: 0, approved: 1, pending: 2, paid: 3, rejected: 4 };
        const paidCountsMap = new Map<string, number>();
        fees.forEach(f => {
            if ((f.type === 'loan_payment' || f.type === 'loan_capital') && f.status === 'paid') {
                const loanId = f.loan_id || f.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
                if (loanId) paidCountsMap.set(loanId, (paidCountsMap.get(loanId) || 0) + 1);
            }
        });
        return [...loans].sort((a, b) => {
            const orderA = statusOrder[a.status] ?? 99;
            const orderB = statusOrder[b.status] ?? 99;
            if (orderA !== orderB) return orderA - orderB;
            const paidA = paidCountsMap.get(a.id) || 0;
            const paidB = paidCountsMap.get(b.id) || 0;
            const pendingA = (a.term_months || 0) - paidA;
            const pendingB = (b.term_months || 0) - paidB;
            if (pendingA !== pendingB) return pendingB - pendingA;
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
    }, [loans, fees]);

    if (!isOpen) return null;

    const activeGroup = sortedLoans.filter(l => l.status === 'active' || l.status === 'approved');
    const finishedGroup = sortedLoans.filter(l => l.status !== 'active' && l.status !== 'approved');

    const renderLoanCard = (loan: any, isActive: boolean) => {
        const member = members.find(m => m.id === loan.user_id);
        const memberInitials = member ? getMemberInitials(member) : '??';
        const avatarColor = member ? getAvatarColor(member.first_name || '', member.last_name || '') : 'bg-slate-100 text-slate-600';
        const amount = Number(loan.amount);
        const rate = Number(loan.interest_rate);
        const term = loan.term_months;
        const { totalPerMonth: cuotaMensual } = computeLoanSplit(loan);
        const paidCount = fees.filter(f =>
            (f.type === 'loan_payment' || f.type === 'loan_capital') &&
            f.status === 'paid' &&
            f.notes?.includes(loan.id)
        ).length;
        const progress = term > 0 ? Math.min((paidCount / term) * 100, 100) : 0;
        // Con dinero cobrado el backend rechaza el borrado (arrastraría los pagos); se usa Reestructurar.
        const hasPayments = fees.some(f =>
            (f.loan_id === loan.id || f.notes?.includes(loan.id)) && Number(f.paid_amount || 0) > 0
        );

        return (
            <div
                key={loan.id}
                className={`group rounded-2xl border transition-all hover:shadow-md ${isActive
                    ? 'bg-white border-emerald-200 border-l-4 border-l-emerald-500 shadow-sm'
                    : 'bg-slate-50/80 border-slate-200 opacity-75 hover:opacity-100'}`}
            >
                <div className="p-3 sm:p-5">
                    <div className="flex items-start gap-3 sm:gap-4">
                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center font-black text-sm shrink-0 shadow-sm border-2 border-white ${avatarColor}`}>
                            {memberInitials}
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <h4 className={`break-words text-sm font-bold ${isActive ? 'text-slate-900' : 'text-slate-500'}`}>
                                        {member ? formatMemberName(member) : 'Desconocido'}
                                    </h4>
                                    <div className="flex items-center gap-2 mt-0.5">
                                        <Calendar className="w-3 h-3 text-slate-400" />
                                        <span className="text-[11px] font-bold text-slate-400">
                                            {new Date(loan.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                                        </span>
                                    </div>
                                </div>
                                <StatusBadge status={loan.status} />
                            </div>

                            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
                                <div className="bg-slate-50 rounded-lg px-3 py-2">
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Monto</p>
                                    <p className={`text-sm font-black ${isActive ? 'text-slate-800' : 'text-slate-500'}`}>${amount.toFixed(2)}</p>
                                </div>
                                <div className="bg-slate-50 rounded-lg px-3 py-2">
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Tasa</p>
                                    <p className="text-sm font-black text-indigo-600">{rate}%</p>
                                </div>
                                <div className="bg-slate-50 rounded-lg px-3 py-2">
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Plazo</p>
                                    <p className={`text-sm font-black ${isActive ? 'text-slate-800' : 'text-slate-500'}`}>{term} meses</p>
                                </div>
                                <div className="bg-slate-50 rounded-lg px-3 py-2">
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Total</p>
                                    <p className={`text-sm font-black ${isActive ? 'text-slate-800' : 'text-slate-500'}`}>${(cuotaMensual * term).toFixed(2)}</p>
                                </div>
                            </div>

                            <div className="mt-3 flex flex-wrap items-center gap-3">
                                <div className="flex-1">
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-[10px] font-bold text-slate-400">Progreso: {paidCount}/{term} cuotas</span>
                                        <span className="text-[10px] font-black text-slate-500">{progress.toFixed(0)}%</span>
                                    </div>
                                    <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                        <div className={`h-full rounded-full transition-all ${isActive ? 'bg-emerald-500' : 'bg-slate-400'}`} style={{ width: `${progress}%` }} />
                                    </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    {isActive && (
                                        <button
                                            onClick={() => { onClose(); onRestructure(loan); }}
                                            className="flex h-11 w-11 items-center justify-center rounded-xl text-blue-400 transition-all hover:bg-blue-50 hover:text-blue-600"
                                            title="Reestructurar"
                                            aria-label="Reestructurar préstamo"
                                        >
                                            <RefreshCw className="w-4 h-4" />
                                        </button>
                                    )}
                                    {!hasPayments && <button
                                        onClick={() => onDelete({ id: loan.id, memberName: member ? formatMemberName(member) : 'Desconocido', amount })}
                                        className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 transition-all hover:bg-rose-50 hover:text-rose-600"
                                        title="Eliminar"
                                        aria-label="Eliminar préstamo"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4" onClick={onClose}>
            <div className="flex h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-3xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-4 sm:px-6 sm:py-5">
                    <div className="min-w-0">
                        <h2 className="text-xl font-black text-slate-900 flex items-center gap-3">
                            <div className="p-2 bg-slate-100 rounded-xl">
                                <HistoryIcon className="w-5 h-5 text-slate-600" />
                            </div>
                            Historial de Préstamos
                        </h2>
                        <p className="text-xs font-bold text-slate-400 mt-1 ml-12">{sortedLoans.length} préstamo{sortedLoans.length !== 1 ? 's' : ''} registrado{sortedLoans.length !== 1 ? 's' : ''}</p>
                    </div>
                    <button onClick={onClose} aria-label="Cerrar" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors hover:bg-slate-100">
                        <XCircle className="w-6 h-6 text-slate-400" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 space-y-6 overflow-y-auto bg-slate-50/50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">
                    {sortedLoans.length === 0 ? (
                        <div className="text-center py-16">
                            <Banknote className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                            <p className="text-slate-400 font-bold">No hay préstamos registrados</p>
                        </div>
                    ) : (
                        <>
                            {activeGroup.length > 0 && (
                                <div>
                                    <div className="flex items-center gap-2 mb-3">
                                        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                        <span className="text-[11px] font-black text-emerald-700 uppercase tracking-widest">Préstamos Activos</span>
                                        <span className="text-[10px] font-bold text-emerald-500 bg-emerald-50 px-2 py-0.5 rounded-full">{activeGroup.length}</span>
                                    </div>
                                    <div className="space-y-3">{activeGroup.map(loan => renderLoanCard(loan, true))}</div>
                                </div>
                            )}

                            {activeGroup.length > 0 && finishedGroup.length > 0 && (
                                <div className="flex items-center gap-3">
                                    <div className="flex-1 h-px bg-slate-200" />
                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Finalizados</span>
                                    <div className="flex-1 h-px bg-slate-200" />
                                </div>
                            )}

                            {finishedGroup.length > 0 && (
                                <div>
                                    {activeGroup.length === 0 && (
                                        <div className="flex items-center gap-2 mb-3">
                                            <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                                            <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Préstamos Finalizados</span>
                                            <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{finishedGroup.length}</span>
                                        </div>
                                    )}
                                    <div className="space-y-2">{finishedGroup.map(loan => renderLoanCard(loan, false))}</div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

function StatusBadge({ status }: { status: string }) {
    const configs: Record<string, { label: string, color: string, icon: any }> = {
        pending: { label: 'Pendiente', color: 'bg-amber-50 text-amber-700 border-amber-100', icon: Clock },
        approved: { label: 'Aprobado', color: 'bg-indigo-50 text-indigo-700 border-indigo-100', icon: CheckCircle2 },
        active: { label: 'Activo', color: 'bg-emerald-50 text-emerald-700 border-emerald-100', icon: TrendingUp },
        paid: { label: 'Pagado', color: 'bg-emerald-50 text-emerald-700 border-emerald-100', icon: CheckCircle2 },
        rejected: { label: 'Rechazado', color: 'bg-rose-50 text-rose-700 border-rose-100', icon: XCircle },
    };
    const config = configs[status] || configs.pending;
    const Icon = config.icon;
    return (
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${config.color}`}>
            <Icon className="w-3.5 h-3.5" />
            {config.label}
        </span>
    );
}
