"use client";

import { useEffect, useMemo, useState } from 'react';
import { UserMinus, Search, ChevronRight, Wallet, Gift, Briefcase, Landmark, Percent, AlertTriangle, PiggyBank, ArrowLeftRight, History, Undo2, CheckCircle2, X, MessageCircle } from 'lucide-react';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { toast } from 'sonner';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';
import { ItemDetailModal } from './suspension/ItemDetailModal';
import { LoanInterestModal } from './suspension/LoanInterestModal';
import { PaySavingsModal } from './suspension/PaySavingsModal';
import GuarantorChargeCard from './suspension/GuarantorChargeCard';
import { FailedMonthsDetail, FailedMonthsOverview, useGroupFailures } from './suspension/FailedMonthsPanel';
import { displayName, fmt, getFamilyMembers, useFamilySuspensionSummary, useMemberSuspensionSummary } from './suspension/suspensionModel';

interface SuspensionTabProps {
    focusedMemberId?: string;
    groupId: string;
    members: Member[];
    fees: Fee[];
    loans: any[];
    groupConfig: any;
    currentTime: Date;
    getAvatarColor: (firstName: string, lastName: string) => string;
    handleSetMemberSuspension: (memberId: string, suspended: boolean, reason?: string) => Promise<{ success: boolean }>;
    handleDeletePendingFees: (memberId: string, chargeIds: string[], asOfDate?: string) => Promise<{ success: boolean }>;
    handleWaiveLoanInterest: (loanId: string, chargeIds?: string[]) => Promise<{ success: boolean }>;
    handleConsolidateLoanCapital: (loanId: string, asOfDate?: string) => Promise<{ success: boolean }>;
    handleSettleMemberSavings: (memberId: string, chargeIds?: string[], linkedUserIds?: string[], asOfDate?: string) => Promise<{ success: boolean; applied?: number }>;
    /** Recarga cargos y grupo después de un cobro al aval. */
    onRefresh?: () => void;
    handleUndoMemberAction: (memberId: string, actionId: string) => Promise<{ success: boolean }>;
    handleSendClosureReport: (memberId: string) => Promise<{ success: boolean }>;
}

interface MemberAction {
    id: string;
    action_type: 'delete_pending_fees' | 'waive_interest' | 'settle_savings';
    performed_by: string | null;
    performed_at: string;
    undone_at: string | null;
    snapshot?: { kind?: string } | null;
}

const ACTION_LABELS: Record<string, string> = {
    delete_pending_fees: 'Eliminó aportes pendientes',
    waive_interest: 'Condonó interés de préstamo',
    settle_savings: 'Liquidó con ahorro',
};

export default function SuspensionTab({
    focusedMemberId, groupId, members, fees, loans, groupConfig, currentTime, getAvatarColor, handleSetMemberSuspension, handleDeletePendingFees, handleWaiveLoanInterest, handleConsolidateLoanCapital, handleSettleMemberSavings, handleUndoMemberAction, handleSendClosureReport, onRefresh
}: SuspensionTabProps) {
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(focusedMemberId || null);
    // Meses con atraso (docs/meses-fallados.md): se recargan cuando cambian los cargos.
    const failures = useGroupFailures(groupId, fees);
    const [confirmAction, setConfirmAction] = useState<'suspend' | 'reactivate' | null>(null);
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);
    const [itemModalType, setItemModalType] = useState<'fee' | 'agasajo' | 'adminFee' | null>(null);
    const [loanModalOpen, setLoanModalOpen] = useState(false);
    const [paySavingsModalOpen, setPaySavingsModalOpen] = useState(false);
    const [modalBusy, setModalBusy] = useState(false);
    const [actions, setActions] = useState<MemberAction[]>([]);
    const [loadingActions, setLoadingActions] = useState(false);
    const [confirmUndoActionId, setConfirmUndoActionId] = useState<string | null>(null);
    const [undoingActionId, setUndoingActionId] = useState<string | null>(null);
    // «Pagar con ahorro» (docs/pagar-con-ahorro.md): reenvía, sin duplicar, los avisos al socio y a quien puso el ahorro.
    const [notifyingActionId, setNotifyingActionId] = useState<string | null>(null);
    const notifySavingsPayment = async (actionId: string) => {
        setNotifyingActionId(actionId);
        try {
            const res = await fetch(`/api/admin/charges/actions/${encodeURIComponent(actionId)}/notify-savings-payment`, { method: 'POST' });
            const body = await res.json().catch(() => null) as { queued?: number; message?: string } | null;
            if (!res.ok) throw new Error(body?.message || 'No se pudieron enviar los avisos');
            if ((body?.queued ?? 0) > 0) toast.success(body?.queued === 1 ? 'Se envió 1 aviso por WhatsApp' : `Se enviaron ${body?.queued} avisos por WhatsApp`);
            else toast.info('Los avisos de este pago ya se habían enviado (o nadie tiene WhatsApp registrado).');
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudieron enviar los avisos');
        } finally {
            setNotifyingActionId(null);
        }
    };
    const [sendingReport, setSendingReport] = useState(false);
    // Vínculo libre (Nivel 2): linkMode ya no está atado a la familia -- arranca
    // sugiriendo la familia del socio (si tiene) pero extraLinkedIds permite agregar
    // cualquier otro socio del grupo vía el picker.
    const [linkMode, setLinkMode] = useState(false);
    const [extraLinkedIds, setExtraLinkedIds] = useState<string[]>([]);
    const [linkPickerOpen, setLinkPickerOpen] = useState(false);
    const [linkPickerSearch, setLinkPickerSearch] = useState('');
    // Fecha de cierre: cuando el cierre real de un socio pasó desde entonces (ej. 3 días),
    // las multas calculadas EN VIVO contra "hoy" (currentTime) siguen creciendo aunque ya
    // debieron congelarse. Este estado hace que todo el panel -- preview y las acciones que
    // se disparan desde aquí (omitir aportes, condonar interés, liquidar ahorro, consolidar
    // capital) -- calculen contra la fecha elegida en vez de currentTime, sin tocar el reloj
    // simulado global (que afectaría todo el resto de la app).
    const [closureDate, setClosureDate] = useState<Date>(currentTime);

    const filteredMembers = useMemo(() => {
        const q = search.trim().toLowerCase();
        const sorted = [...members].sort((a, b) => displayName(a).localeCompare(displayName(b)));
        if (!q) return sorted;
        return sorted.filter(m => displayName(m).includes(q) || (m.cedula || '').includes(q));
    }, [members, search]);

    const selectedMember = members.find(m => m.id === (focusedMemberId || selectedId)) || null;
    const summary = useMemberSuspensionSummary(selectedMember, fees, loans, groupConfig, closureDate);
    const familyMembers = useMemo(
        () => selectedMember ? getFamilyMembers(selectedMember.id, members) : [],
        [selectedMember, members]
    );
    const hasFamily = familyMembers.length > 1;
    // Conjunto vinculado real: familia (sugerencia por defecto) + lo que el admin haya
    // agregado a mano con el picker, sin duplicados.
    const linkedMembers = useMemo(() => {
        if (!selectedMember) return [];
        const base = hasFamily ? familyMembers : [selectedMember];
        const extra = members.filter(m => extraLinkedIds.includes(m.id) && !base.some(b => b.id === m.id));
        return [...base, ...extra];
    }, [selectedMember, hasFamily, familyMembers, members, extraLinkedIds]);
    const canLink = linkedMembers.length > 1;
    const familySummary = useFamilySuspensionSummary(canLink ? linkedMembers : [], fees, loans, groupConfig, closureDate);
    const activeLinkMode = linkMode && canLink;
    const activeSummary = activeLinkMode ? familySummary : summary;
    const isSuspended = selectedMember?.status === 'suspended';

    // En modo vinculado se combina el Historial de TODOS los miembros vinculados --
    // una liquidación cruzada queda guardada solo bajo el socio "ancla" desde el que
    // se disparó, así que verla desde el perfil de otro miembro vinculado requiere
    // traer las acciones de todos y mezclarlas.
    const fetchActions = async (memberIds: string[]) => {
        setLoadingActions(true);
        try {
            const results = await Promise.all(memberIds.map(id =>
                fetch(`/api/admin/charges/group/${groupId}/member/${id}/actions`).then(r => r.json())
            ));
            const merged = results.flatMap(d => Array.isArray(d) ? d : []);
            merged.sort((a, b) => new Date(b.performed_at).getTime() - new Date(a.performed_at).getTime());
            setActions(merged);
        } catch (e) {
            console.error('Error cargando historial de acciones:', e);
            setActions([]);
        } finally {
            setLoadingActions(false);
        }
    };

    const historyScopeIds = activeLinkMode ? linkedMembers.map(m => m.id) : (selectedMember ? [selectedMember.id] : []);

    useEffect(() => {
        setExtraLinkedIds([]);
        setLinkMode(false);
    }, [selectedMember?.id]);

    useEffect(() => {
        if (selectedMember) fetchActions(historyScopeIds);
        else setActions([]);
    }, [selectedMember?.id, activeLinkMode, extraLinkedIds.join(',')]);

    const handleConfirm = async () => {
        if (!selectedMember || !confirmAction) return;
        setSaving(true);
        const targetState = confirmAction === 'suspend';
        let res: { success: boolean };
        if (activeLinkMode) {
            const results = await Promise.all(linkedMembers.map(m => handleSetMemberSuspension(m.id, targetState, reason.trim() || undefined)));
            res = { success: results.every(r => r.success) };
        } else {
            res = await handleSetMemberSuspension(selectedMember.id, targetState, reason.trim() || undefined);
        }
        setSaving(false);
        if (res.success) {
            setConfirmAction(null);
            setReason('');
        }
    };

    // Modal "Pagar con ahorro": el admin elige puntualmente qué deudas pagar con el
    // ahorro disponible, en vez de liquidar automáticamente todo lo que alcance.
    // linkedUserIds va directo al backend (que valida contra el grupo) -- un solo
    // endpoint cubre tanto el caso individual como cualquier combinación vinculada.
    const handleConfirmPaySavings = async (chargeIds: string[]) => {
        if (!selectedMember) return;
        setModalBusy(true);
        const res = await handleSettleMemberSavings(
            selectedMember.id,
            chargeIds,
            activeLinkMode ? linkedMembers.map(m => m.id) : undefined,
            closureDate.toISOString()
        );
        setModalBusy(false);
        if (res.success) {
            setPaySavingsModalOpen(false);
            fetchActions(historyScopeIds);
        }
    };

    // Modal de detalle por ítem (Aportes/Agasajo/Administrativo): el admin elige
    // puntualmente qué cuotas pendientes omitir, en vez de un botón "eliminar todas".
    const handleOmitFeeCharges = async (selections: { memberId: string; chargeIds: string[] }[]) => {
        setModalBusy(true);
        const results = await Promise.all(selections.map(s => handleDeletePendingFees(s.memberId, s.chargeIds, closureDate.toISOString())));
        setModalBusy(false);
        if (results.every(r => r.success)) {
            setItemModalType(null);
            fetchActions(historyScopeIds);
        }
    };

    // Modal de "Interés de Préstamos": el admin elige puntualmente qué cuotas de
    // interés omitir por préstamo (agrupadas por loanId, una llamada por préstamo).
    const handleOmitLoanInterest = async (selections: { loanId: string; chargeIds: string[] }[]) => {
        setModalBusy(true);
        const results = await Promise.all(selections.map(s => handleWaiveLoanInterest(s.loanId, s.chargeIds)));
        setModalBusy(false);
        if (results.every(r => r.success)) {
            setLoanModalOpen(false);
            fetchActions(historyScopeIds);
        }
    };

    const [consolidatingLoanId, setConsolidatingLoanId] = useState<string | null>(null);
    const handleConsolidateCapitalClick = async (loanId: string) => {
        setConsolidatingLoanId(loanId);
        const res = await handleConsolidateLoanCapital(loanId, closureDate.toISOString());
        setConsolidatingLoanId(null);
        if (res.success) fetchActions(historyScopeIds);
    };

    const handleConfirmUndo = async () => {
        if (!confirmUndoActionId || !selectedMember) return;
        setUndoingActionId(confirmUndoActionId);
        const res = await handleUndoMemberAction(selectedMember.id, confirmUndoActionId);
        setUndoingActionId(null);
        setConfirmUndoActionId(null);
        if (res.success) fetchActions(historyScopeIds);
    };

    const handleSendReportClick = async () => {
        if (!selectedMember) return;
        setSendingReport(true);
        await handleSendClosureReport(selectedMember.id);
        setSendingReport(false);
    };

    const Card = ({ icon: Icon, label, value, count, tone, onClick }: { icon: any; label: string; value: number; count?: number; tone: 'debt' | 'favor' | 'fine'; onClick?: () => void }) => {
        const styles = {
            debt: { bg: 'bg-white', border: 'border-slate-200', iconBg: 'bg-slate-100', iconText: 'text-slate-500', valueText: 'text-slate-800' },
            fine: { bg: 'bg-rose-50/60', border: 'border-rose-100', iconBg: 'bg-rose-100', iconText: 'text-rose-500', valueText: 'text-rose-700' },
            favor: { bg: 'bg-emerald-50/60', border: 'border-emerald-100', iconBg: 'bg-emerald-100', iconText: 'text-emerald-600', valueText: 'text-emerald-700' },
        }[tone];
        const Tag: any = onClick ? 'button' : 'div';
        return (
            <Tag
                onClick={onClick}
                className={`${styles.bg} rounded-2xl border ${styles.border} p-4 text-left w-full ${onClick ? 'hover:border-slate-300 hover:shadow-sm transition-all cursor-pointer' : ''}`}
            >
                <div className="flex items-center gap-2.5 mb-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${styles.iconBg}`}>
                        <Icon className={`w-4 h-4 ${styles.iconText}`} />
                    </div>
                    <span className="text-[11px] font-black uppercase tracking-widest text-slate-500 leading-tight">{label}</span>
                </div>
                <span className={`text-xl font-black tracking-tight ${styles.valueText}`}>{fmt(value)}</span>
                {typeof count === 'number' && count > 0 && (
                    <p className="text-[10px] font-semibold text-slate-400 mt-1">
                        {count} cargo{count !== 1 ? 's' : ''} pendiente{count !== 1 ? 's' : ''}{onClick ? ' — ver detalle' : ''}
                    </p>
                )}
            </Tag>
        );
    };

    const displaySummary = activeSummary || summary;

    return (
        <div className="animate-in fade-in duration-500 max-w-7xl mx-auto pb-8">
            {focusedMemberId && selectedMember?.status === 'suspended' && <p className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-950">Suspendido · Sin cuotas nuevas ni avisos ordinarios · Historial conservado</p>}
            {!focusedMemberId && <div className="mb-6">
                <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                    <UserMinus className="w-8 h-8 text-rose-600" />
                    Suspensión de Socios
                </h2>
                <p className="text-slate-500 font-medium mt-1">
                    Revisa deudas y ahorros antes de suspender. Un socio suspendido no recibe cuotas nuevas ni avisos ordinarios; si debe capital de préstamo, puede recibir un recordatorio semanal. Su historial se conserva.
                </p>
            </div>}
            {!focusedMemberId && <FailedMonthsOverview data={failures} onSelect={setSelectedId} />}

            <div className={focusedMemberId ? 'grid grid-cols-1 gap-5' : 'grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5'}>
                {/* Member picker */}
                {!focusedMemberId && <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col lg:max-h-[70vh]">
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
                    <div className="flex-1 p-2 space-y-1 lg:overflow-y-auto">
                        {filteredMembers.map(m => {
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
                                        <p className="text-sm font-bold leading-snug text-slate-700 capitalize">{displayName(m)}</p>
                                        <MemberStatusBadge status={m.status} isActive={m.is_active} />
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                                </button>
                            );
                        })}
                        {filteredMembers.length === 0 && (
                            <p className="text-center text-sm text-slate-400 py-6">Sin resultados</p>
                        )}
                    </div>
                </div>}

                {/* Detail panel */}
                {!selectedMember || !displaySummary ? (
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
                                    <div className="mt-1"><MemberStatusBadge status={selectedMember.status} isActive={selectedMember.is_active} /></div>
                                    {isSuspended && (selectedMember.suspended_at || selectedMember.suspended_reason) && (
                                        <p className="mt-1 text-xs font-semibold text-rose-700">
                                            {selectedMember.suspended_at ? `Desde ${new Date(selectedMember.suspended_at).toLocaleDateString('es-ES')}` : ''}
                                            {selectedMember.suspended_reason ? ` — ${selectedMember.suspended_reason}` : ''}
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
                                    {activeLinkMode
                                        ? (isSuspended ? 'Reactivar vinculados' : 'Suspender vinculados')
                                        : (isSuspended ? 'Reactivar socio' : 'Suspender socio')}
                                </button>
                            )}
                        </div>

                        <FailedMonthsDetail data={failures} userId={selectedMember.id} />

                        <div className={`rounded-2xl border p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${activeLinkMode ? 'bg-indigo-50/60 border-indigo-200' : 'bg-white border-slate-200'}`}>
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="flex -space-x-2 shrink-0">
                                    {linkedMembers.slice(0, 5).map(m => (
                                        <div
                                            key={m.id}
                                            title={displayName(m)}
                                            className={`w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-black border-2 border-white ${getAvatarColor(m.first_name, m.last_name)}`}
                                        >
                                            {(m.first_name?.[0] || '').toUpperCase()}{(m.last_name?.[0] || '').toUpperCase()}
                                        </div>
                                    ))}
                                </div>
                                <div className="min-w-0">
                                    <p className="text-sm font-black text-slate-700">
                                        {canLink ? `Vinculado con ${linkedMembers.length - 1} más` : 'Sin vínculos'}
                                    </p>
                                    <p className="text-xs font-semibold text-slate-500 sm:truncate">
                                        {canLink ? linkedMembers.map(displayName).join(' · ') : 'Agrega cualquier socio del grupo para cruzar ahorro y deuda'}
                                    </p>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:shrink-0">
                                <button
                                    onClick={() => setLinkPickerOpen(true)}
                                    className="min-h-11 px-3.5 py-2 rounded-xl text-sm sm:min-h-0 sm:text-xs font-black bg-slate-100 hover:bg-slate-200 text-slate-600 transition-all"
                                >
                                    + Vincular miembro
                                </button>
                                {canLink && (
                                    <button
                                        onClick={() => setLinkMode(v => !v)}
                                        className={`min-h-11 px-3.5 py-2 rounded-xl text-sm sm:min-h-0 sm:text-xs font-black transition-all ${activeLinkMode ? 'bg-indigo-600 hover:bg-indigo-700 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}
                                    >
                                        {activeLinkMode ? 'Viendo análisis conjunto' : 'Ver análisis conjunto'}
                                    </button>
                                )}
                            </div>
                        </div>

                        {linkPickerOpen && (
                            <div className="rounded-2xl border border-slate-200 bg-white p-4">
                                <div className="flex items-center justify-between mb-3">
                                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">Vincular socio del grupo</p>
                                    <button onClick={() => { setLinkPickerOpen(false); setLinkPickerSearch(''); }} className="text-slate-400 hover:text-slate-600">
                                        <X size={16} />
                                    </button>
                                </div>
                                <div className="relative mb-2">
                                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                    <input
                                        value={linkPickerSearch}
                                        onChange={e => setLinkPickerSearch(e.target.value)}
                                        placeholder="Buscar por nombre o cédula..."
                                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-indigo-400"
                                    />
                                </div>
                                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                                    {members
                                        .filter(m => !linkedMembers.some(l => l.id === m.id))
                                        .filter(m => {
                                            const q = linkPickerSearch.trim().toLowerCase();
                                            return !q || displayName(m).includes(q) || (m.cedula || '').includes(q);
                                        })
                                        .map(m => (
                                            <button
                                                key={m.id}
                                                onClick={() => {
                                                    setExtraLinkedIds(ids => [...ids, m.id]);
                                                    setLinkMode(true);
                                                }}
                                                className="w-full flex items-center gap-3 py-2 text-left hover:bg-slate-50 rounded-lg px-1"
                                            >
                                                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black ${getAvatarColor(m.first_name, m.last_name)}`}>
                                                    {(m.first_name?.[0] || '').toUpperCase()}{(m.last_name?.[0] || '').toUpperCase()}
                                                </div>
                                                <span className="text-sm font-semibold text-slate-700 capitalize">{displayName(m)}</span>
                                            </button>
                                        ))}
                                </div>
                                {extraLinkedIds.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-slate-100">
                                        {members.filter(m => extraLinkedIds.includes(m.id)).map(m => (
                                            <span key={m.id} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-bold capitalize">
                                                {displayName(m)}
                                                <button onClick={() => setExtraLinkedIds(ids => ids.filter(id => id !== m.id))} className="hover:text-indigo-900">
                                                    <X size={11} />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 flex items-center justify-between gap-4 flex-wrap">
                            <div className="min-w-0">
                                <p className="text-xs font-black uppercase tracking-widest text-amber-700">Fecha de cierre</p>
                                <p className="mt-0.5 text-[11px] font-semibold text-amber-800">Multas y saldos calculados a esta fecha</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <input
                                    type="date"
                                    value={closureDate.toISOString().slice(0, 10)}
                                    max={currentTime.toISOString().slice(0, 10)}
                                    onChange={(e) => {
                                        if (!e.target.value) return;
                                        const [y, m, d] = e.target.value.split('-').map(Number);
                                        setClosureDate(new Date(y, m - 1, d, 23, 59, 59, 999));
                                    }}
                                    className="px-3 py-2.5 bg-white border border-amber-300 rounded-xl text-sm font-bold text-amber-800 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
                                />
                                {closureDate.toDateString() !== currentTime.toDateString() && (
                                    <button
                                        onClick={() => setClosureDate(currentTime)}
                                        className="px-3 py-2.5 rounded-xl text-xs font-black text-amber-700 hover:bg-amber-100 transition-all"
                                    >
                                        Volver a hoy
                                    </button>
                                )}
                            </div>
                        </div>

                        <div>
                            <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">
                                Valores Pendientes {activeLinkMode ? '(familia)' : ''}
                            </h3>
                            <p className="text-[11px] font-semibold text-slate-400 mb-3">
                                Toca Aportes, Agasajo, Administrativo o Interés Préstamos para ver el detalle por cuota y elegir cuáles omitir -- reversible desde el Historial.
                            </p>
                            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                                <Card icon={Wallet} label="Aportes" value={displaySummary.fee.pending} count={displaySummary.fee.pendingCount} tone="debt" onClick={displaySummary.fee.pendingCount > 0 ? () => setItemModalType('fee') : undefined} />
                                <Card icon={Gift} label="Agasajo" value={displaySummary.agasajo.pending} count={displaySummary.agasajo.pendingCount} tone="debt" onClick={displaySummary.agasajo.pendingCount > 0 ? () => setItemModalType('agasajo') : undefined} />
                                <Card icon={Briefcase} label="Administrativo" value={displaySummary.adminFee.pending} count={displaySummary.adminFee.pendingCount} tone="debt" onClick={displaySummary.adminFee.pendingCount > 0 ? () => setItemModalType('adminFee') : undefined} />
                                <Card icon={Landmark} label="Capital Préstamos" value={displaySummary.loanCapital.pending} count={displaySummary.loanCapital.pendingCount} tone="debt" />
                                <Card icon={Percent} label="Interés Préstamos" value={displaySummary.loanInterest.pending} count={displaySummary.loanInterest.pendingCount} tone="debt" onClick={displaySummary.loansWithPendingInterest.length > 0 ? () => setLoanModalOpen(true) : undefined} />
                                <Card icon={AlertTriangle} label="Multas" value={displaySummary.fines.pending} count={displaySummary.fines.pendingCount} tone="fine" />
                            </div>
                        </div>

                        <div>
                            <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Valores A Favor {activeLinkMode ? '(familia)' : ''}</h3>
                            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                                <Card icon={PiggyBank} label="Aportes Ahorrados" value={displaySummary.fee.favor} tone="favor" />
                                <Card icon={Gift} label="Agasajo Pagado" value={displaySummary.agasajo.favor} tone="favor" />
                                {displaySummary.finesPaid > 0 && (
                                    <Card icon={AlertTriangle} label="Multas Ya Pagadas" value={displaySummary.finesPaid} tone="fine" />
                                )}
                            </div>
                        </div>

                        <div className="bg-slate-900 rounded-2xl p-5 flex items-center justify-between gap-4">
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                    Neto {activeLinkMode ? 'Familiar' : ''} (A favor − Pendiente)
                                </p>
                                <p className={`text-2xl font-black tracking-tighter mt-1 ${displaySummary.net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                    {displaySummary.net >= 0 ? '+' : ''}{fmt(displaySummary.net)}
                                </p>
                                <p className="text-xs text-slate-400 max-w-[280px] mt-1.5">
                                    Elige qué deudas pagar con el ahorro disponible.
                                </p>
                            </div>
                            {displaySummary.fee.favor + displaySummary.agasajo.favor > 0 && displaySummary.totalPending > 0 && (
                                <button
                                    onClick={() => setPaySavingsModalOpen(true)}
                                    className="shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-600 text-white transition-all"
                                >
                                    <ArrowLeftRight className="w-4 h-4" />
                                    {activeLinkMode ? 'Pagar con ahorro (cruzado)' : 'Pagar con ahorro'}
                                </button>
                            )}
                        </div>

                        <GuarantorChargeCard groupId={groupId} memberId={selectedMember.id} refreshKey={fees}
                            onDone={() => { onRefresh?.(); fetchActions(historyScopeIds); }} />

                        <div>
                            <div className="flex items-center justify-between gap-3 mb-3">
                                <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                                    <History className="w-3.5 h-3.5" />
                                    Historial Reciente {activeLinkMode ? '(familia)' : ''}
                                </h3>
                                <button
                                    onClick={handleSendReportClick}
                                    disabled={sendingReport}
                                    className="shrink-0 flex min-h-11 sm:min-h-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-all disabled:opacity-50"
                                    title="Envía por WhatsApp el resumen de lo condonado, lo pagado con ahorro y lo pendiente"
                                >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    {sendingReport ? 'Enviando...' : 'Enviar resumen por WhatsApp'}
                                </button>
                            </div>
                            {loadingActions ? (
                                <p className="text-sm text-slate-400">Cargando...</p>
                            ) : actions.length === 0 ? (
                                <p className="text-sm text-slate-400">Sin acciones registradas.</p>
                            ) : (
                                <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                                    {actions.map(a => (
                                        <div key={a.id} className="p-3.5 flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-slate-700">{a.snapshot?.kind === 'guarantor_charge' ? 'Cobró al aval' : a.snapshot?.kind === 'pay_with_savings' ? 'Pagó con ahorro' : ACTION_LABELS[a.action_type] || a.action_type}</p>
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
                                                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                                                {a.snapshot?.kind === 'pay_with_savings' && (
                                                    <button
                                                        type="button"
                                                        onClick={() => void notifySavingsPayment(a.id)}
                                                        disabled={notifyingActionId === a.id}
                                                        className="flex min-h-11 sm:min-h-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black text-emerald-700 hover:bg-emerald-50 border border-emerald-200 transition-all disabled:opacity-50"
                                                        title="Avisa por WhatsApp al socio y a quien puso el ahorro (no repite un aviso ya enviado)"
                                                    >
                                                        <MessageCircle className="w-3.5 h-3.5" />
                                                        {notifyingActionId === a.id ? 'Enviando…' : 'Enviar avisos'}
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => setConfirmUndoActionId(a.id)}
                                                    disabled={undoingActionId === a.id}
                                                    className="shrink-0 flex min-h-11 sm:min-h-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black text-slate-600 hover:bg-slate-100 border border-slate-200 transition-all disabled:opacity-50"
                                                >
                                                    <Undo2 className="w-3.5 h-3.5" />
                                                    Deshacer
                                                </button>
                                                </div>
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
                title={activeLinkMode ? '¿Reactivar a todos los vinculados?' : '¿Reactivar socio?'}
                message={activeLinkMode
                    ? `${linkedMembers.map(displayName).join(', ')} volverán a recibir cuotas y notificaciones normalmente.`
                    : `${selectedMember ? displayName(selectedMember) : 'Este socio'} volverá a recibir cuotas y notificaciones normalmente.`}
                type="success"
                confirmText="Reactivar"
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

            {itemModalType && selectedMember && (
                <ItemDetailModal
                    type={itemModalType}
                    people={activeLinkMode ? linkedMembers : [selectedMember]}
                    fees={fees}
                    groupConfig={groupConfig}
                    currentTime={closureDate}
                    isFamilyMode={activeLinkMode}
                    onClose={() => setItemModalType(null)}
                    onOmit={handleOmitFeeCharges}
                    busy={modalBusy}
                />
            )}

            {loanModalOpen && selectedMember && (
                <LoanInterestModal
                    people={activeLinkMode ? linkedMembers : [selectedMember]}
                    fees={fees}
                    loans={loans}
                    currentTime={closureDate}
                    isFamilyMode={activeLinkMode}
                    onClose={() => setLoanModalOpen(false)}
                    onOmit={handleOmitLoanInterest}
                    busy={modalBusy}
                    onConsolidateCapital={handleConsolidateCapitalClick}
                    consolidatingLoanId={consolidatingLoanId}
                />
            )}

            {paySavingsModalOpen && selectedMember && displaySummary && (
                <PaySavingsModal
                    people={activeLinkMode ? linkedMembers : [selectedMember]}
                    fees={fees}
                    loans={loans}
                    groupConfig={groupConfig}
                    currentTime={closureDate}
                    availableFavor={displaySummary.fee.favor + displaySummary.agasajo.favor}
                    isFamilyMode={activeLinkMode}
                    onClose={() => setPaySavingsModalOpen(false)}
                    onPay={handleConfirmPaySavings}
                    busy={modalBusy}
                />
            )}
        </div>
    );
}
