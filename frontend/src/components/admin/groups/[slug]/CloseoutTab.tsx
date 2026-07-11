"use client";

import React, { useEffect, useMemo, useState } from 'react';
import {
    UserMinus, Search, Undo2, CheckCircle2, AlertTriangle, Wallet, Gift, Briefcase,
    Percent, Banknote, Users, X, Calendar, History as HistoryIcon, PiggyBank, ArrowRight,
} from 'lucide-react';
import { toast } from 'sonner';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { Member } from '@/app/admin/groups/[slug]/types';
import { computeLoanSplit } from '@/utils/financialUtils';

interface CloseoutTabProps {
    groupId: string;
    members: Member[];
    loans: any[];
    currentTime: Date;
    getAvatarColor: (firstName: string, lastName: string) => string;
    fetchFees: () => void;
}

interface DebtItem {
    chargeId: string;
    userId: string;
    type: string;
    period: string;
    outstanding: number;
    label: string;
}

interface SavingsItem {
    chargeId: string;
    userId: string;
    type: string;
    period: string;
    available: number;
}

interface Statement {
    groupId: string;
    userId: string;
    closeoutMonth: string;
    linkedUserIds: string[];
    chargeableDebts: DebtItem[];
    omittedChargeIds: string[];
    // Un socio puede tener más de un préstamo activo -- cada uno con capital futuro
    // pendiente se consolida por separado (ver closeout.service.ts).
    consolidatedCapitals: { loanId: string; period: string; totalAmount: number; supersededChargeIds: string[] }[];
    savingsAvailable: SavingsItem[];
    totals: { totalChargeable: number; totalOmitted: number; totalSavingsAvailable: number };
}

interface Closure {
    id: string;
    user_id: string;
    member_name: string;
    closeout_month: string;
    total_charged: string;
    total_settled: string;
    net_balance: string;
    status: 'active' | 'reversed';
    performed_at: string;
}

const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const displayName = (m: Member) =>
    `${m.last_name || ''} ${m.second_last_name || ''} ${m.first_name || ''} ${m.middle_name || ''}`
        .replace(/\s+/g, ' ').trim().toLowerCase();

// Mismo mapeo de tipo -> etiqueta/ícono/orden que el resto de la app (ver
// MemberPaymentPanel.tsx getTypeLabel/getTypeSortOrder) -- para que "Cierre de Cuenta"
// se sienta parte del mismo sistema en vez de una pantalla aparte.
const DEBT_GROUPS: { types: string[]; label: string; icon: any; accent: string }[] = [
    { types: ['adminFee'], label: 'Gestión', icon: Briefcase, accent: 'text-slate-500' },
    { types: ['fee'], label: 'Aporte', icon: Wallet, accent: 'text-emerald-600' },
    { types: ['agasajo'], label: 'Agasajo', icon: Gift, accent: 'text-pink-600' },
    { types: ['loan_interest'], label: 'Interés de Préstamo', icon: Percent, accent: 'text-indigo-600' },
    { types: ['loan_capital'], label: 'Capital de Préstamo', icon: Banknote, accent: 'text-amber-600' },
    { types: ['loan_payment'], label: 'Cuota de Préstamo (antigua)', icon: Banknote, accent: 'text-amber-600' },
];

function groupDebts(debts: DebtItem[]) {
    return DEBT_GROUPS
        .map(g => ({ ...g, items: debts.filter(d => g.types.includes(d.type)) }))
        .filter(g => g.items.length > 0);
}

export default function CloseoutTab({ groupId, members, loans, currentTime, getAvatarColor, fetchFees }: CloseoutTabProps) {
    const currentPeriod = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;

    const [searchQuery, setSearchQuery] = useState('');
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
    const [closeoutMonth, setCloseoutMonth] = useState(currentPeriod);
    const [linkedUserIds, setLinkedUserIds] = useState<string[]>([]);
    const [showLinkPicker, setShowLinkPicker] = useState(false);

    const [statement, setStatement] = useState<Statement | null>(null);
    const [loadingStatement, setLoadingStatement] = useState(false);
    const [settleChargeIds, setSettleChargeIds] = useState<string[]>([]);
    const [applying, setApplying] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    const [closures, setClosures] = useState<Closure[]>([]);
    const [loadingClosures, setLoadingClosures] = useState(false);
    const [reversingId, setReversingId] = useState<string | null>(null);

    const sortedMembers = useMemo(
        () => [...members].sort((a, b) => displayName(a).localeCompare(displayName(b))),
        [members],
    );

    const filteredMembers = useMemo(() => {
        if (!searchQuery) return sortedMembers;
        const q = searchQuery.toLowerCase();
        return sortedMembers.filter(m => displayName(m).includes(q));
    }, [sortedMembers, searchQuery]);

    const selectedMember = useMemo(() => members.find(m => m.id === selectedMemberId) || null, [members, selectedMemberId]);
    const linkableMembers = useMemo(
        () => sortedMembers.filter(m => m.id !== selectedMemberId && !linkedUserIds.includes(m.id)),
        [sortedMembers, selectedMemberId, linkedUserIds],
    );

    // Préstamos activos/aprobados del socio seleccionado -- se muestran siempre que
    // haya alguno, para que quede claro que el cierre SÍ los está contemplando (antes
    // esta información no se mostraba en absoluto).
    const memberLoans = useMemo(() => {
        if (!selectedMemberId) return [];
        return loans.filter(l => l.user_id === selectedMemberId && (l.status === 'active' || l.status === 'approved'));
    }, [loans, selectedMemberId]);

    const loadClosures = async () => {
        setLoadingClosures(true);
        try {
            const res = await fetch(`/api/admin/closeout/group/${groupId}?t=${Date.now()}`);
            const data = await res.json();
            setClosures(Array.isArray(data) ? data : []);
        } catch {
            setClosures([]);
        } finally {
            setLoadingClosures(false);
        }
    };

    useEffect(() => { if (groupId) loadClosures(); }, [groupId]);

    useEffect(() => {
        setStatement(null);
        setSettleChargeIds([]);
    }, [selectedMemberId, closeoutMonth, linkedUserIds]);

    const loadPreview = async () => {
        if (!selectedMemberId) return;
        setLoadingStatement(true);
        try {
            const res = await fetch('/api/admin/closeout/preview', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ groupId, userId: selectedMemberId, closeoutMonth, linkedUserIds }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                toast.error(err.message || 'Error al calcular el estado de cuenta');
                return;
            }
            const data: Statement = await res.json();
            setStatement(data);
            setSettleChargeIds(data.chargeableDebts.map(d => d.chargeId)); // por defecto, saldar todo con el ahorro disponible
        } catch {
            toast.error('Error de conexión al calcular el estado de cuenta');
        } finally {
            setLoadingStatement(false);
        }
    };

    // Simulación en vivo del reparto (oldest-first), mismo criterio que aplicará el
    // backend -- solo para mostrarle al admin qué quedaría cubierto antes de confirmar.
    const simulation = useMemo(() => {
        if (!statement) return null;
        let remaining = statement.totals.totalSavingsAvailable;
        let covered = 0;
        let stillOwed = 0;
        const byId = new Map(statement.chargeableDebts.map(d => [d.chargeId, d]));
        for (const id of settleChargeIds) {
            const debt = byId.get(id);
            if (!debt) continue;
            const applied = Math.min(debt.outstanding, Math.max(0, remaining));
            covered += applied;
            stillOwed += debt.outstanding - applied;
            remaining -= applied;
        }
        const untouchedDebts = statement.chargeableDebts.filter(d => !settleChargeIds.includes(d.chargeId));
        const untouchedTotal = untouchedDebts.reduce((s, d) => s + d.outstanding, 0);
        return {
            covered,
            stillOwed: stillOwed + untouchedTotal,
            leftoverSavings: Math.max(0, remaining),
        };
    }, [statement, settleChargeIds]);

    const toggleSettle = (chargeId: string) => {
        setSettleChargeIds(prev => prev.includes(chargeId) ? prev.filter(id => id !== chargeId) : [...prev, chargeId]);
    };

    const handleApply = async () => {
        if (!selectedMemberId || !statement) return;
        setApplying(true);
        try {
            const res = await fetch('/api/admin/closeout/apply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ groupId, userId: selectedMemberId, closeoutMonth, linkedUserIds, settleChargeIds }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                toast.error(err.message || 'Error al aplicar el cierre de cuenta');
                return;
            }
            toast.success('Cierre de cuenta aplicado');
            setShowConfirm(false);
            setStatement(null);
            setSelectedMemberId(null);
            setLinkedUserIds([]);
            fetchFees();
            loadClosures();
        } catch {
            toast.error('Error de conexión al aplicar el cierre');
        } finally {
            setApplying(false);
        }
    };

    const handleReverse = async (closureId: string) => {
        setReversingId(closureId);
        try {
            const res = await fetch(`/api/admin/closeout/${closureId}/reverse`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                toast.error(err.message || 'No se pudo deshacer -- algo cambió desde el cierre');
                return;
            }
            toast.success('Cierre deshecho');
            fetchFees();
            loadClosures();
        } catch {
            toast.error('Error de conexión al deshacer');
        } finally {
            setReversingId(null);
        }
    };

    const debtGroups = statement ? groupDebts(statement.chargeableDebts) : [];

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* Selector de miembro */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden lg:col-span-1 lg:sticky lg:top-6">
                <div className="p-5 border-b border-slate-100 bg-gradient-to-r from-rose-50 to-white">
                    <h3 className="font-black text-slate-900 flex items-center gap-2">
                        <UserMinus className="w-5 h-5 text-rose-500" /> Cierre de Cuenta
                    </h3>
                    <p className="text-xs text-slate-400 font-medium mt-1">Elige un socio para simular su retiro del grupo.</p>
                </div>
                <div className="p-4">
                    <div className="relative mb-3">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            placeholder="Buscar socio..."
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-100 focus:border-rose-300"
                        />
                    </div>
                    <div className="space-y-1.5 max-h-[480px] overflow-y-auto -mx-1 px-1">
                        {filteredMembers.map(m => {
                            const isActive = selectedMemberId === m.id;
                            const initials = `${(m.last_name || '?')[0]}${(m.first_name || '?')[0]}`.toUpperCase();
                            return (
                                <button
                                    key={m.id}
                                    onClick={() => setSelectedMemberId(m.id)}
                                    className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-sm transition-all border ${isActive ? 'bg-rose-50 border-rose-200 border-l-4 border-l-rose-500' : 'hover:bg-slate-50 border-transparent'}`}
                                >
                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black shrink-0 border-2 border-white shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                                        {initials}
                                    </div>
                                    <span className={`capitalize flex-1 truncate ${isActive ? 'font-bold text-slate-900' : 'text-slate-700'}`}>{displayName(m)}</span>
                                    {m.is_closed && (
                                        <span className="text-[9px] font-black text-rose-600 bg-rose-100 px-1.5 py-0.5 rounded-full uppercase tracking-wide shrink-0">
                                            Cerrado
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                        {filteredMembers.length === 0 && (
                            <div className="text-sm text-slate-400 px-3 py-6 text-center">Sin resultados.</div>
                        )}
                    </div>
                </div>
            </div>

            {/* Panel principal */}
            <div className="lg:col-span-2 space-y-6">
                {!selectedMember ? (
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 text-center">
                        <UserMinus className="w-10 h-10 text-slate-200 mx-auto mb-3" />
                        <p className="text-slate-400 font-medium">Selecciona un socio en la lista para simular su cierre de cuenta.</p>
                    </div>
                ) : (
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                        {/* Header del socio */}
                        <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-rose-50 to-white flex items-center justify-between">
                            <div className="flex items-center gap-4">
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-lg font-black shrink-0 border-2 border-white shadow-sm ${getAvatarColor(selectedMember.first_name, selectedMember.last_name)}`}>
                                    {(selectedMember.first_name?.[0] || '').toUpperCase()}{(selectedMember.last_name?.[0] || '').toUpperCase()}
                                </div>
                                <div>
                                    <h4 className="font-black text-xl text-slate-900 capitalize leading-tight">{displayName(selectedMember)}</h4>
                                    <p className="text-xs text-slate-400 font-bold uppercase tracking-wide mt-0.5">Simulación de cierre de cuenta</p>
                                </div>
                            </div>
                            {selectedMember.is_closed && (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border bg-rose-50 text-rose-700 border-rose-200 shrink-0">
                                    <AlertTriangle className="w-3.5 h-3.5" /> Ya tiene un cierre activo
                                </span>
                            )}
                        </div>

                        <div className="p-6 space-y-6">
                            {/* Préstamos activos -- para que quede explícito que el sistema SÍ los contempla */}
                            <div>
                                <div className="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-1.5">
                                    <Banknote className="w-3.5 h-3.5" /> Préstamo(s) activo(s)
                                </div>
                                {memberLoans.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-400">
                                        Sin préstamo activo -- el cierre no generará capital ni interés que cobrar.
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {memberLoans.map(loan => {
                                            const { totalPerMonth } = computeLoanSplit(loan);
                                            const consolidated = statement?.consolidatedCapitals.find(c => c.loanId === loan.id);
                                            return (
                                                <div key={loan.id} className="rounded-xl border border-amber-200 border-l-4 border-l-amber-400 bg-amber-50/40 p-4">
                                                    <div className="grid grid-cols-4 gap-3">
                                                        <div className="bg-white/70 rounded-lg px-3 py-2">
                                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Monto</p>
                                                            <p className="text-sm font-black text-slate-800">{fmt(Number(loan.amount))}</p>
                                                        </div>
                                                        <div className="bg-white/70 rounded-lg px-3 py-2">
                                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Tasa</p>
                                                            <p className="text-sm font-black text-indigo-600">{Number(loan.interest_rate)}%</p>
                                                        </div>
                                                        <div className="bg-white/70 rounded-lg px-3 py-2">
                                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Plazo</p>
                                                            <p className="text-sm font-black text-slate-800">{loan.term_months} meses</p>
                                                        </div>
                                                        <div className="bg-white/70 rounded-lg px-3 py-2">
                                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Cuota mensual</p>
                                                            <p className="text-sm font-black text-slate-800">{fmt(totalPerMonth)}</p>
                                                        </div>
                                                    </div>
                                                    {consolidated && consolidated.totalAmount > 0 && (
                                                        <div className="mt-3 flex items-center gap-2 text-xs bg-amber-100 text-amber-800 rounded-lg px-3 py-2 font-medium">
                                                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                                                            El cierre consolidará {fmt(consolidated.totalAmount)} de capital futuro ({consolidated.supersededChargeIds.length} cuota(s)) en una sola cuota tipo agasajo -- arrastra mes a mes, sin multa.
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Controles */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                        <Calendar className="w-3.5 h-3.5" /> Mes de cierre
                                    </label>
                                    <input
                                        type="month"
                                        value={closeoutMonth}
                                        onChange={e => setCloseoutMonth(e.target.value)}
                                        className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-100 focus:border-rose-300"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                        <Users className="w-3.5 h-3.5" /> Ahorro vinculado
                                    </label>
                                    <button
                                        onClick={() => setShowLinkPicker(true)}
                                        className="w-full mt-1.5 px-3 py-2.5 border border-dashed border-slate-300 rounded-xl text-sm font-bold text-slate-500 hover:border-emerald-400 hover:text-emerald-600 hover:bg-emerald-50/50 transition-colors flex items-center gap-2 justify-center"
                                    >
                                        <Users className="w-4 h-4" /> Vincular miembro ({linkedUserIds.length})
                                    </button>
                                </div>
                            </div>

                            {linkedUserIds.length > 0 && (
                                <div className="flex flex-wrap gap-2 -mt-2">
                                    {linkedUserIds.map(id => {
                                        const m = members.find(x => x.id === id);
                                        if (!m) return null;
                                        return (
                                            <span key={id} className="text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full pl-3 pr-1.5 py-1 flex items-center gap-1.5 capitalize">
                                                {displayName(m)}
                                                <button onClick={() => setLinkedUserIds(prev => prev.filter(x => x !== id))} className="hover:bg-emerald-100 rounded-full p-0.5">
                                                    <X className="w-3 h-3" />
                                                </button>
                                            </span>
                                        );
                                    })}
                                </div>
                            )}

                            <button
                                onClick={loadPreview}
                                disabled={loadingStatement}
                                className="w-full py-3 bg-slate-900 text-white font-black rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors"
                            >
                                {loadingStatement ? 'Calculando...' : 'Simular estado de cuenta'}
                            </button>

                            {statement && (
                                <div className="space-y-5 pt-2 border-t border-slate-100">
                                    <div className="grid grid-cols-3 gap-3">
                                        <div className="rounded-xl border border-rose-200 border-l-4 border-l-rose-500 bg-rose-50/50 p-4">
                                            <div className="text-[10px] font-black text-rose-500 uppercase tracking-widest">Se cobra</div>
                                            <div className="text-xl font-black text-rose-700 mt-0.5">{fmt(statement.totals.totalChargeable)}</div>
                                        </div>
                                        <div className="rounded-xl border border-slate-200 border-l-4 border-l-slate-400 bg-slate-50 p-4">
                                            <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Se omite</div>
                                            <div className="text-xl font-black text-slate-600 mt-0.5">{statement.omittedChargeIds.length} cuota(s)</div>
                                        </div>
                                        <div className="rounded-xl border border-emerald-200 border-l-4 border-l-emerald-500 bg-emerald-50/50 p-4">
                                            <div className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Ahorro disponible</div>
                                            <div className="text-xl font-black text-emerald-700 mt-0.5">{fmt(statement.totals.totalSavingsAvailable)}</div>
                                        </div>
                                    </div>

                                    {debtGroups.length > 0 && (
                                        <div>
                                            <div className="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-2">
                                                Elige qué saldar con el ahorro disponible
                                            </div>
                                            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                                                {debtGroups.map(group => {
                                                    const Icon = group.icon;
                                                    const groupTotal = group.items.reduce((s, d) => s + d.outstanding, 0);
                                                    return (
                                                        <div key={group.label} className="rounded-xl border border-slate-200 overflow-hidden">
                                                            <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border-b border-slate-100">
                                                                <span className={`flex items-center gap-1.5 text-xs font-black uppercase tracking-wide ${group.accent}`}>
                                                                    <Icon className="w-3.5 h-3.5" /> {group.label}
                                                                </span>
                                                                <span className="text-xs font-bold text-slate-500">{fmt(groupTotal)}</span>
                                                            </div>
                                                            <div className="divide-y divide-slate-50">
                                                                {group.items.map(d => (
                                                                    <label key={d.chargeId} className="flex items-center gap-2.5 text-sm px-3 py-2 hover:bg-slate-50 cursor-pointer">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={settleChargeIds.includes(d.chargeId)}
                                                                            onChange={() => toggleSettle(d.chargeId)}
                                                                            className="w-4 h-4 rounded accent-emerald-600"
                                                                        />
                                                                        <span className="flex-1 text-slate-700">{d.label}</span>
                                                                        <span className="font-mono font-bold text-slate-600">{fmt(d.outstanding)}</span>
                                                                    </label>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {simulation && (
                                        <div className="bg-slate-50 rounded-xl p-4 text-sm space-y-2 border border-slate-100">
                                            <div className="flex justify-between items-center">
                                                <span className="text-slate-500 font-medium">Cubierto con ahorro</span>
                                                <span className="font-black text-emerald-600">{fmt(simulation.covered)}</span>
                                            </div>
                                            <div className="flex justify-between items-center">
                                                <span className="text-slate-500 font-medium">Queda pendiente</span>
                                                <span className="font-black text-rose-600">{fmt(simulation.stillOwed)}</span>
                                            </div>
                                            <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                                                <span className="text-slate-500 font-medium">Ahorro sobrante (a devolver)</span>
                                                <span className="font-black text-slate-700">{fmt(simulation.leftoverSavings)}</span>
                                            </div>
                                        </div>
                                    )}

                                    <button
                                        onClick={() => setShowConfirm(true)}
                                        className="w-full py-3 bg-rose-600 text-white font-black rounded-xl hover:bg-rose-700 transition-colors flex items-center justify-center gap-2 shadow-sm"
                                    >
                                        <CheckCircle2 className="w-4 h-4" /> Confirmar cierre de cuenta
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* Historial */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="p-5 border-b border-slate-100 flex items-center gap-2">
                        <HistoryIcon className="w-4 h-4 text-slate-400" />
                        <h4 className="font-black text-slate-900">Historial de cierres</h4>
                    </div>
                    <div className="p-4">
                        {loadingClosures ? (
                            <div className="text-sm text-slate-400 px-2 py-4 text-center">Cargando...</div>
                        ) : closures.length === 0 ? (
                            <div className="text-sm text-slate-400 px-2 py-4 text-center">Sin cierres registrados.</div>
                        ) : (
                            <div className="space-y-2">
                                {closures.map(c => {
                                    const m = members.find(x => x.id === c.user_id);
                                    return (
                                        <div key={c.id} className="flex items-center justify-between px-3 py-2.5 rounded-xl border border-slate-100 hover:bg-slate-50/50">
                                            <div className="flex items-center gap-3 min-w-0">
                                                {m && (
                                                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-[10px] font-black shrink-0 border-2 border-white shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                                                        {(m.first_name?.[0] || '').toUpperCase()}{(m.last_name?.[0] || '').toUpperCase()}
                                                    </div>
                                                )}
                                                <div className="min-w-0">
                                                    <div className="font-bold text-sm capitalize truncate">{c.member_name?.toLowerCase()}</div>
                                                    <div className="text-xs text-slate-400">
                                                        {c.closeout_month} · Cobrado {fmt(Number(c.total_charged))} · Saldado {fmt(Number(c.total_settled))}
                                                        {c.status === 'reversed' && <span className="ml-2 text-slate-400">(deshecho)</span>}
                                                    </div>
                                                </div>
                                            </div>
                                            {c.status === 'active' ? (
                                                <button
                                                    onClick={() => handleReverse(c.id)}
                                                    disabled={reversingId === c.id}
                                                    className="text-xs font-bold text-slate-500 hover:text-rose-600 flex items-center gap-1 disabled:opacity-50 shrink-0 px-2 py-1 rounded-lg hover:bg-rose-50"
                                                >
                                                    <Undo2 className="w-3.5 h-3.5" /> Deshacer
                                                </button>
                                            ) : (
                                                <span className="text-xs text-slate-300 shrink-0">Deshecho</span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {showLinkPicker && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setShowLinkPicker(false)} />
                    <div className="relative bg-white rounded-2xl shadow-2xl p-5 w-full max-w-sm max-h-[70vh] overflow-y-auto">
                        <div className="flex items-center justify-between mb-3">
                            <h4 className="font-black text-slate-900">Vincular ahorro de otro miembro</h4>
                            <button onClick={() => setShowLinkPicker(false)} className="p-1 hover:bg-slate-100 rounded-lg"><X className="w-4 h-4" /></button>
                        </div>
                        <div className="space-y-1">
                            {linkableMembers.map(m => (
                                <button
                                    key={m.id}
                                    onClick={() => { setLinkedUserIds(prev => [...prev, m.id]); setShowLinkPicker(false); }}
                                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 text-sm capitalize flex items-center gap-2.5"
                                >
                                    <PiggyBank className="w-4 h-4 text-emerald-500" /> {displayName(m)}
                                </button>
                            ))}
                            {linkableMembers.length === 0 && <div className="text-sm text-slate-400 px-3 py-2">No hay más miembros disponibles.</div>}
                        </div>
                    </div>
                </div>
            )}

            <ConfirmationModal
                isOpen={showConfirm}
                onClose={() => setShowConfirm(false)}
                onConfirm={handleApply}
                title="¿Aplicar cierre de cuenta?"
                message={`Se cobrarán ${fmt(statement?.totals.totalChargeable || 0)}, se omitirán ${statement?.omittedChargeIds.length || 0} cuota(s) futura(s) y se usará el ahorro disponible según lo elegido. Esta acción se puede deshacer mientras nada más cambie los cargos afectados.`}
                confirmText="Aplicar cierre"
                type="danger"
                loading={applying}
            />
        </div>
    );
}
