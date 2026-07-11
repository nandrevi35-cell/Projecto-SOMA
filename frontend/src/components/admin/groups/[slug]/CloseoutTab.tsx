"use client";

import React, { useEffect, useMemo, useState } from 'react';
import {
    UserMinus, ChevronRight, Search, Undo2, CheckCircle2, AlertTriangle, Wallet, Gift, Briefcase,
    Percent, Banknote, Users, X, Calendar, History as HistoryIcon, PiggyBank, ArrowLeftRight, ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';
import { computeLoanSplit } from '@/utils/financialUtils';

// Mismo redondeo a centavos que ChargesService.roundCents en backend -- evita que la
// simulación en vivo del modal diverja del backend por arrastre de flotantes.
const roundCents = (n: number) => Math.round(n * 100) / 100;

interface CloseoutTabProps {
    groupId: string;
    members: Member[];
    loans: any[];
    fees: Fee[];
    currentTime: Date;
    getAvatarColor: (firstName: string, lastName: string) => string;
    fetchFees: () => void;
}

// Resumen rápido e independiente del preview del backend -- se calcula apenas se
// vincula un miembro, sin esperar a "Simular estado de cuenta", para que quede claro
// de inmediato qué tiene esa persona (antes no se mostraba absolutamente nada de un
// miembro vinculado). Mismo criterio de "pendiente" que el resto de la app
// (amount - (paid_amount - fine_amount)), sin calcular multa -- esto es solo contexto,
// el cálculo real y exacto vive en CloseoutService.buildStatement.
function quickMemberSummary(userId: string, fees: Fee[]) {
    let pendingFee = 0, pendingAgasajo = 0, pendingAdmin = 0, paidSavings = 0;
    for (const f of fees) {
        if (f.user_id !== userId) continue;
        const amount = Number(f.amount);
        const paidAmount = Number(f.paid_amount || 0);
        const fineAmount = Number(f.fine_amount || 0);
        if (f.status === 'paid' || f.status === 'partial') {
            if (f.type === 'fee' || f.type === 'agasajo') paidSavings += Math.max(0, paidAmount - fineAmount);
        }
        if (f.status !== 'pending' && f.status !== 'partial') continue;
        const pending = Math.max(0, amount - (paidAmount - fineAmount));
        if (f.type === 'fee') pendingFee += pending;
        else if (f.type === 'agasajo') pendingAgasajo += pending;
        else if (f.type === 'adminFee') pendingAdmin += pending;
    }
    return { pendingFee, pendingAgasajo, pendingAdmin, paidSavings };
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

// Mismo mapeo de tipo -> etiqueta/ícono que el resto de la app (ver
// MemberPaymentPanel.tsx getTypeLabel) -- para que "Cierre de Cuenta" se sienta parte
// del mismo sistema visual en vez de una pantalla aparte.
const DEBT_TYPE_META: Record<string, { label: string; section: string; icon: any; accent: string }> = {
    adminFee: { label: 'Administrativo', section: 'Administrativo', icon: Briefcase, accent: 'text-slate-500' },
    fee: { label: 'Aporte', section: 'Aportes', icon: Wallet, accent: 'text-emerald-600' },
    agasajo: { label: 'Agasajo', section: 'Agasajo', icon: Gift, accent: 'text-pink-600' },
    loan_interest: { label: 'Interés Préstamo', section: 'Interés Préstamos', icon: Percent, accent: 'text-indigo-600' },
    loan_capital: { label: 'Capital Préstamo', section: 'Capital Préstamos', icon: Banknote, accent: 'text-amber-600' },
    loan_payment: { label: 'Cuota Préstamo (antigua)', section: 'Préstamos (formato antiguo)', icon: Banknote, accent: 'text-amber-600' },
};
const DEBT_TYPE_ORDER = ['adminFee', 'fee', 'agasajo', 'loan_capital', 'loan_interest', 'loan_payment'];

function metaFor(type: string) {
    return DEBT_TYPE_META[type] || { label: type, section: type, icon: Wallet, accent: 'text-slate-500' };
}

// Tarjeta de estadística clicable -- mismo patrón que el panel de Suspensión
// eliminado (icono en caja de color, etiqueta en mayúsculas, valor grande).
function StatCard({ icon: Icon, label, value, sublabel, tone }: { icon: any; label: string; value: string; sublabel?: string; tone: 'debt' | 'favor' | 'muted' }) {
    const styles = {
        debt: { bg: 'bg-rose-50/60', border: 'border-rose-100', iconBg: 'bg-rose-100', iconText: 'text-rose-500', valueText: 'text-rose-700' },
        favor: { bg: 'bg-emerald-50/60', border: 'border-emerald-100', iconBg: 'bg-emerald-100', iconText: 'text-emerald-600', valueText: 'text-emerald-700' },
        muted: { bg: 'bg-white', border: 'border-slate-200', iconBg: 'bg-slate-100', iconText: 'text-slate-500', valueText: 'text-slate-800' },
    }[tone];
    return (
        <div className={`${styles.bg} rounded-2xl border ${styles.border} p-4`}>
            <div className="flex items-center gap-2.5 mb-3">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${styles.iconBg}`}>
                    <Icon className={`w-4 h-4 ${styles.iconText}`} />
                </div>
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-500 leading-tight">{label}</span>
            </div>
            <span className={`text-xl font-black tracking-tight ${styles.valueText}`}>{value}</span>
            {sublabel && <p className="text-[10px] font-semibold text-slate-400 mt-1">{sublabel}</p>}
        </div>
    );
}

// Modal "Elegir qué saldar con el ahorro disponible" -- mismo patrón que
// PaySavingsModal del panel de Suspensión eliminado: secciones por tipo, "Seleccionar
// todos" por sección, y cobertura en vivo por fila en el orden en que se van marcando
// (mismo criterio que aplicará applyCloseout en el backend).
function SettleModal({
    debts, savingsAvailable, initialSelected, onClose, onConfirm,
}: {
    debts: DebtItem[]; savingsAvailable: number; initialSelected: string[];
    onClose: () => void; onConfirm: (chargeIds: string[]) => void;
}) {
    const [selected, setSelected] = useState<Set<string>>(new Set(initialSelected));

    const toggle = (id: string) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const sections = useMemo(
        () => DEBT_TYPE_ORDER
            .map(type => ({ type, meta: metaFor(type), items: debts.filter(d => d.type === type) }))
            .filter(s => s.items.length > 0),
        [debts],
    );

    const toggleSection = (items: DebtItem[]) => {
        const allSelected = items.every(d => selected.has(d.chargeId));
        setSelected(prev => {
            const next = new Set(prev);
            for (const d of items) {
                if (allSelected) next.delete(d.chargeId); else next.add(d.chargeId);
            }
            return next;
        });
    };

    const byId = useMemo(() => new Map(debts.map(d => [d.chargeId, d])), [debts]);
    const selectedTotal = debts.filter(d => selected.has(d.chargeId)).reduce((s, d) => s + d.outstanding, 0);
    const exceedsAvailable = selectedTotal > savingsAvailable;

    // Cobertura en vivo: mismo orden en que se seleccionó (Set preserva orden de
    // inserción), coincide con el criterio de applyCloseout (recorre settleChargeIds
    // en el orden elegido por el admin, cubriendo con el ahorro más antiguo primero).
    const { coverageById, remainingAvailable } = useMemo(() => {
        const map = new Map<string, { covered: number; remaining: number }>();
        let running = savingsAvailable;
        for (const id of selected) {
            const d = byId.get(id);
            if (!d) continue;
            const covered = roundCents(Math.min(d.outstanding, Math.max(running, 0)));
            const remaining = roundCents(d.outstanding - covered);
            map.set(id, { covered, remaining });
            running = roundCents(running - covered);
        }
        return { coverageById: map, remainingAvailable: Math.max(running, 0) };
    }, [byId, selected, savingsAvailable]);

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                    <h3 className="text-lg font-black text-slate-800">Saldar con ahorro disponible</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                    <p className="text-[11px] font-semibold text-slate-400">
                        Se cubren en el orden en que las vayas marcando, hasta agotar el ahorro disponible -- lo que no alcance queda como deuda exigible normal.
                    </p>
                    {sections.length === 0 ? (
                        <p className="text-sm text-slate-400">Sin deudas exigibles.</p>
                    ) : sections.map(section => {
                        const allSelected = section.items.every(d => selected.has(d.chargeId));
                        const Icon = section.meta.icon;
                        return (
                            <div key={section.type}>
                                <div className="flex items-center justify-between mb-2">
                                    <h4 className={`text-xs font-black uppercase tracking-widest flex items-center gap-1.5 ${section.meta.accent}`}>
                                        <Icon className="w-3.5 h-3.5" /> {section.meta.section}
                                    </h4>
                                    <button onClick={() => toggleSection(section.items)} className="text-[11px] font-bold text-emerald-600 hover:text-emerald-700 transition-colors">
                                        {allSelected ? 'Deseleccionar todos' : 'Seleccionar todos'}
                                    </button>
                                </div>
                                <div className="space-y-1.5">
                                    {section.items.map(d => {
                                        const coverage = coverageById.get(d.chargeId);
                                        const isPartial = !!coverage && coverage.remaining > 0.005;
                                        return (
                                            <label key={d.chargeId} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                                                <input type="checkbox" checked={selected.has(d.chargeId)} onChange={() => toggle(d.chargeId)} className="w-4 h-4 accent-emerald-600" />
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm font-bold text-slate-700">{d.label}</p>
                                                    {isPartial && (
                                                        <p className="text-[11px] font-black text-amber-600 mt-0.5">
                                                            Cubre {fmt(coverage!.covered)} · queda debiendo {fmt(coverage!.remaining)}
                                                        </p>
                                                    )}
                                                </div>
                                                <span className={`text-sm font-black ${isPartial ? 'text-amber-600' : 'text-slate-700'}`}>{fmt(d.outstanding)}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
                <div className="p-4 border-t border-slate-100 shrink-0 space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-slate-400">
                            Ahorro disponible: <span className={`font-black ${exceedsAvailable ? 'text-amber-600' : 'text-slate-700'}`}>{fmt(remainingAvailable)}</span>
                            {selected.size > 0 && <span className="text-slate-300"> (de {fmt(savingsAvailable)})</span>}
                        </span>
                        <span className={exceedsAvailable ? 'text-amber-600' : 'text-slate-400'}>
                            Seleccionado: <span className="font-black">{fmt(selectedTotal)}</span>
                        </span>
                    </div>
                    {exceedsAvailable && (
                        <p className="text-[11px] font-semibold text-amber-600">
                            El ahorro no alcanza para todo lo seleccionado -- se cubrirá en orden hasta agotarse, dejando el resto como deuda exigible.
                        </p>
                    )}
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-slate-400">{selected.size} cargo{selected.size !== 1 ? 's' : ''} seleccionado{selected.size !== 1 ? 's' : ''}</p>
                        <div className="flex items-center gap-2">
                            <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 transition-all">Cancelar</button>
                            <button
                                onClick={() => onConfirm(Array.from(selected))}
                                className="px-4 py-2.5 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-600 text-white transition-all"
                            >
                                Aplicar selección
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function LinkMemberModal({ members, onClose, onPick }: { members: Member[]; onClose: () => void; onPick: (id: string) => void }) {
    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-xl p-5 w-full max-w-sm max-h-[70vh] overflow-hidden flex flex-col">
                <div className="flex items-center justify-between mb-3 shrink-0">
                    <h4 className="font-black text-slate-800">Vincular ahorro de otro miembro</h4>
                    <button onClick={onClose} className="p-1 hover:bg-slate-100 rounded-lg"><X className="w-4 h-4" /></button>
                </div>
                <div className="space-y-1 overflow-y-auto">
                    {members.map(m => (
                        <button
                            key={m.id}
                            onClick={() => onPick(m.id)}
                            className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 text-sm capitalize flex items-center gap-2.5"
                        >
                            <PiggyBank className="w-4 h-4 text-emerald-500" /> {displayName(m)}
                        </button>
                    ))}
                    {members.length === 0 && <div className="text-sm text-slate-400 px-3 py-2">No hay más miembros disponibles.</div>}
                </div>
            </div>
        </div>
    );
}

export default function CloseoutTab({ groupId, members, loans, fees, currentTime, getAvatarColor, fetchFees }: CloseoutTabProps) {
    const currentPeriod = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;

    const [search, setSearch] = useState('');
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
    const [closeoutMonth, setCloseoutMonth] = useState(currentPeriod);
    const [linkedUserIds, setLinkedUserIds] = useState<string[]>([]);
    const [showLinkPicker, setShowLinkPicker] = useState(false);
    const [showSettleModal, setShowSettleModal] = useState(false);

    const [statement, setStatement] = useState<Statement | null>(null);
    const [loadingStatement, setLoadingStatement] = useState(false);
    const [settleChargeIds, setSettleChargeIds] = useState<string[]>([]);
    const [applying, setApplying] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    const [closures, setClosures] = useState<Closure[]>([]);
    const [loadingClosures, setLoadingClosures] = useState(false);
    const [reversingId, setReversingId] = useState<string | null>(null);

    const filteredMembers = useMemo(() => {
        const q = search.trim().toLowerCase();
        const sorted = [...members].sort((a, b) => displayName(a).localeCompare(displayName(b)));
        if (!q) return sorted;
        return sorted.filter(m => displayName(m).includes(q) || (m.cedula || '').includes(q));
    }, [members, search]);

    const selectedMember = useMemo(() => members.find(m => m.id === selectedMemberId) || null, [members, selectedMemberId]);
    const linkableMembers = useMemo(
        () => members.filter(m => m.id !== selectedMemberId && !linkedUserIds.includes(m.id)).sort((a, b) => displayName(a).localeCompare(displayName(b))),
        [members, selectedMemberId, linkedUserIds],
    );

    // Préstamos activos/aprobados del socio seleccionado -- se muestran siempre que
    // haya alguno, para que quede explícito que el cierre SÍ los está contemplando.
    const memberLoans = useMemo(() => {
        if (!selectedMemberId) return [];
        return loans.filter(l => l.user_id === selectedMemberId && (l.status === 'active' || l.status === 'approved'));
    }, [loans, selectedMemberId]);

    const linkedMembers = useMemo(
        () => linkedUserIds.map(id => members.find(m => m.id === id)).filter((m): m is Member => !!m),
        [linkedUserIds, members],
    );

    // Ahorro disponible desglosado por persona -- antes de esto, vincular a alguien
    // solo subía un número total sin decir de quién venía esa plata.
    const savingsByUser = useMemo(() => {
        if (!statement) return new Map<string, number>();
        const map = new Map<string, number>();
        for (const s of statement.savingsAvailable) {
            map.set(s.userId, roundCents((map.get(s.userId) || 0) + s.available));
        }
        return map;
    }, [statement]);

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

    // Simulación en vivo del reparto (mismo orden/criterio que applyCloseout en el
    // backend) -- solo para mostrarle al admin qué quedaría cubierto antes de confirmar.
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
        const untouchedTotal = statement.chargeableDebts.filter(d => !settleChargeIds.includes(d.chargeId)).reduce((s, d) => s + d.outstanding, 0);
        return { covered, stillOwed: stillOwed + untouchedTotal, leftoverSavings: Math.max(0, remaining) };
    }, [statement, settleChargeIds]);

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

    const debtsByType = useMemo(() => {
        if (!statement) return new Map<string, DebtItem[]>();
        const map = new Map<string, DebtItem[]>();
        for (const d of statement.chargeableDebts) {
            const arr = map.get(d.type) || [];
            arr.push(d);
            map.set(d.type, arr);
        }
        return map;
    }, [statement]);

    return (
        <div className="max-w-7xl mx-auto pb-8">
            <div className="mb-6">
                <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                    <UserMinus className="w-8 h-8 text-rose-600" />
                    Cierre de Cuenta
                </h2>
                <p className="text-slate-500 font-medium mt-1">
                    Simula el retiro de un socio: qué se cobra, qué se omite y qué se salda con su ahorro (o el de un familiar vinculado), en un solo cierre reversible.
                </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5">
                {/* Member picker */}
                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col max-h-[75vh]">
                    <div className="p-3 border-b border-slate-100 bg-slate-50">
                        <div className="relative">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                placeholder="Buscar socio..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 focus:border-rose-400 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none transition-all placeholder:text-slate-400"
                            />
                        </div>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2 space-y-1">
                        {filteredMembers.map(m => (
                            <button
                                key={m.id}
                                onClick={() => setSelectedMemberId(m.id)}
                                className={`w-full px-3 py-2.5 flex items-center gap-3 rounded-xl transition-all text-left border ${selectedMemberId === m.id ? 'bg-rose-50 border-rose-200' : 'border-transparent hover:bg-slate-50 hover:border-slate-200'}`}
                            >
                                <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-xs font-black shrink-0 border-2 border-white shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                                    {(m.first_name?.[0] || '').toUpperCase()}{(m.last_name?.[0] || '').toUpperCase()}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-bold text-slate-700 capitalize truncate">{displayName(m)}</p>
                                    {m.is_closed && (
                                        <span className="text-[10px] font-black uppercase tracking-widest text-rose-500">Cerrado</span>
                                    )}
                                </div>
                                <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                            </button>
                        ))}
                        {filteredMembers.length === 0 && (
                            <p className="text-center text-sm text-slate-400 py-6">Sin resultados</p>
                        )}
                    </div>
                </div>

                {/* Detail panel */}
                {!selectedMember ? (
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm flex items-center justify-center p-16 text-center">
                        <div>
                            <UserMinus className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                            <p className="text-slate-500 font-semibold">Selecciona un socio para simular su cierre de cuenta.</p>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-5">
                        {/* Member header */}
                        <div className={`rounded-3xl border shadow-sm p-5 flex items-center justify-between gap-4 flex-wrap ${selectedMember.is_closed ? 'bg-rose-50/60 border-rose-200' : 'bg-white border-slate-200'}`}>
                            <div className="flex items-center gap-4">
                                <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-sm font-black border-2 border-white shadow-sm ${getAvatarColor(selectedMember.first_name, selectedMember.last_name)}`}>
                                    {(selectedMember.first_name?.[0] || '').toUpperCase()}{(selectedMember.last_name?.[0] || '').toUpperCase()}
                                </div>
                                <div>
                                    <p className="text-lg font-black text-slate-800 capitalize tracking-tight">{displayName(selectedMember)}</p>
                                    {selectedMember.is_closed ? (
                                        <p className="text-xs font-bold text-rose-600 flex items-center gap-1.5 mt-0.5">
                                            <ShieldAlert className="w-3.5 h-3.5" /> Ya tiene un cierre de cuenta activo
                                        </p>
                                    ) : (
                                        <p className="text-xs font-bold text-emerald-600 flex items-center gap-1.5 mt-0.5">
                                            <CheckCircle2 className="w-3.5 h-3.5" /> Activo en el grupo
                                        </p>
                                    )}
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-3 py-2">
                                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                    <input
                                        type="month"
                                        value={closeoutMonth}
                                        onChange={e => setCloseoutMonth(e.target.value)}
                                        className="text-sm font-bold text-slate-700 focus:outline-none bg-transparent"
                                    />
                                </div>
                                <button
                                    onClick={() => setShowLinkPicker(true)}
                                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold border border-dashed border-slate-300 text-slate-500 hover:border-emerald-400 hover:text-emerald-600 hover:bg-emerald-50/50 transition-colors"
                                >
                                    <Users className="w-4 h-4" /> Vincular ({linkedUserIds.length})
                                </button>
                            </div>
                        </div>

                        {linkedMembers.length > 0 && (
                            <div>
                                <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3 flex items-center gap-1.5">
                                    <Users className="w-3.5 h-3.5" /> Ahorro Vinculado ({linkedMembers.length})
                                </h3>
                                <div className="space-y-2">
                                    {linkedMembers.map(m => {
                                        const q = quickMemberSummary(m.id, fees);
                                        const theirLoans = loans.filter(l => l.user_id === m.id && (l.status === 'active' || l.status === 'approved'));
                                        const contributed = savingsByUser.get(m.id) || 0;
                                        return (
                                            <div key={m.id} className="bg-white rounded-2xl border border-emerald-200 p-4">
                                                <div className="flex items-center justify-between mb-3">
                                                    <div className="flex items-center gap-2.5">
                                                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-xs font-black shrink-0 border-2 border-white shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                                                            {(m.first_name?.[0] || '').toUpperCase()}{(m.last_name?.[0] || '').toUpperCase()}
                                                        </div>
                                                        <p className="text-sm font-black text-slate-800 capitalize">{displayName(m)}</p>
                                                    </div>
                                                    <button
                                                        onClick={() => setLinkedUserIds(prev => prev.filter(x => x !== m.id))}
                                                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                                        title="Quitar de la lista de vinculados"
                                                    >
                                                        <X className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                    <div className="bg-emerald-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-emerald-600 uppercase tracking-widest">Ahorro pagado</p>
                                                        <p className="text-sm font-black text-emerald-700">{fmt(q.paidSavings)}</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Aporte pendiente</p>
                                                        <p className="text-sm font-black text-slate-800">{fmt(q.pendingFee)}</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Agasajo pendiente</p>
                                                        <p className="text-sm font-black text-slate-800">{fmt(q.pendingAgasajo)}</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Gestión pendiente</p>
                                                        <p className="text-sm font-black text-slate-800">{fmt(q.pendingAdmin)}</p>
                                                    </div>
                                                </div>
                                                {statement && (
                                                    <p className="text-[11px] font-bold text-emerald-600 mt-2.5">
                                                        Aporta {fmt(contributed)} al ahorro disponible de este cierre.
                                                    </p>
                                                )}
                                                {theirLoans.length > 0 ? (
                                                    <div className="mt-2.5 flex items-center gap-2 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2 font-semibold">
                                                        <Banknote className="w-3.5 h-3.5 shrink-0" />
                                                        Tiene préstamo propio activo (no se ve afectado por este cierre -- solo se usa su ahorro).
                                                    </div>
                                                ) : null}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Préstamos activos -- para que quede explícito que el sistema SÍ los contempla */}
                        <div>
                            <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3 flex items-center gap-1.5">
                                <Banknote className="w-3.5 h-3.5" /> Préstamo(s) Activo(s)
                            </h3>
                            {memberLoans.length === 0 ? (
                                <div className="bg-white rounded-2xl border border-dashed border-slate-200 px-4 py-3.5 text-sm text-slate-400">
                                    Sin préstamo activo -- el cierre no generará capital ni interés que cobrar.
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    {memberLoans.map(loan => {
                                        const { totalPerMonth } = computeLoanSplit(loan);
                                        const consolidated = statement?.consolidatedCapitals.find(c => c.loanId === loan.id);
                                        return (
                                            <div key={loan.id} className="bg-white rounded-2xl border border-slate-200 p-4">
                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Monto</p>
                                                        <p className="text-sm font-black text-slate-800">{fmt(Number(loan.amount))}</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Tasa</p>
                                                        <p className="text-sm font-black text-indigo-600">{Number(loan.interest_rate)}%</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Plazo</p>
                                                        <p className="text-sm font-black text-slate-800">{loan.term_months} meses</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Cuota mensual</p>
                                                        <p className="text-sm font-black text-slate-800">{fmt(totalPerMonth)}</p>
                                                    </div>
                                                </div>
                                                {consolidated && consolidated.totalAmount > 0 && (
                                                    <div className="mt-3 flex items-center gap-2 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2 font-semibold">
                                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                                        Se consolidará {fmt(consolidated.totalAmount)} de capital futuro ({consolidated.supersededChargeIds.length} cuota(s)) en una sola cuota tipo agasajo -- arrastra mes a mes, sin multa.
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <button
                            onClick={loadPreview}
                            disabled={loadingStatement}
                            className="w-full py-3 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 disabled:opacity-50 transition-colors"
                        >
                            {loadingStatement ? 'Calculando...' : 'Simular estado de cuenta'}
                        </button>

                        {statement && (
                            <>
                                <div>
                                    <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Se Cobra</h3>
                                    {DEBT_TYPE_ORDER.filter(t => debtsByType.has(t)).length === 0 ? (
                                        <p className="text-sm text-slate-400">Sin deudas exigibles.</p>
                                    ) : (
                                        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                                            {DEBT_TYPE_ORDER.filter(t => debtsByType.has(t)).map(type => {
                                                const items = debtsByType.get(type)!;
                                                const meta = metaFor(type);
                                                const total = items.reduce((s, d) => s + d.outstanding, 0);
                                                return (
                                                    <StatCard key={type} icon={meta.icon} label={meta.section} value={fmt(total)} sublabel={`${items.length} cargo${items.length !== 1 ? 's' : ''}`} tone="debt" />
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>

                                <div>
                                    <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Se Omite / Ahorro Disponible</h3>
                                    <div className="grid grid-cols-2 gap-3">
                                        <StatCard icon={AlertTriangle} label="Se omite (futuro)" value={`${statement.omittedChargeIds.length} cuota(s)`} tone="muted" />
                                        <StatCard icon={PiggyBank} label="Ahorro disponible" value={fmt(statement.totals.totalSavingsAvailable)} sublabel={linkedUserIds.length > 0 ? 'incluye ahorro vinculado' : undefined} tone="favor" />
                                    </div>
                                </div>

                                {/* Barra "Neto" -- mismo tratamiento visual que el panel de Suspensión eliminado */}
                                <div className="bg-slate-900 rounded-2xl p-5 flex items-center justify-between gap-4 flex-wrap">
                                    <div>
                                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Resultado de la simulación</p>
                                        {simulation ? (
                                            <>
                                                <p className={`text-2xl font-black tracking-tighter mt-1 ${simulation.stillOwed <= 0.005 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                                    {simulation.stillOwed <= 0.005 ? 'Saldado' : `Queda debiendo ${fmt(simulation.stillOwed)}`}
                                                </p>
                                                <p className="text-xs text-slate-400 max-w-[320px] mt-1.5">
                                                    Cubierto con ahorro: {fmt(simulation.covered)} · Ahorro sobrante (a devolver): {fmt(simulation.leftoverSavings)}
                                                </p>
                                            </>
                                        ) : (
                                            <p className="text-xs text-slate-400 mt-1.5">Elige qué deudas saldar con el ahorro disponible.</p>
                                        )}
                                    </div>
                                    {statement.chargeableDebts.length > 0 && (
                                        <button
                                            onClick={() => setShowSettleModal(true)}
                                            className="shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-600 text-white transition-all"
                                        >
                                            <ArrowLeftRight className="w-4 h-4" />
                                            Elegir qué saldar
                                        </button>
                                    )}
                                </div>

                                <button
                                    onClick={() => setShowConfirm(true)}
                                    className="w-full py-3 bg-rose-600 text-white font-black rounded-2xl hover:bg-rose-700 transition-colors flex items-center justify-center gap-2 shadow-sm"
                                >
                                    <CheckCircle2 className="w-4 h-4" /> Confirmar cierre de cuenta
                                </button>
                            </>
                        )}

                        {/* Historial */}
                        <div>
                            <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3 flex items-center gap-1.5">
                                <HistoryIcon className="w-3.5 h-3.5" /> Historial de Cierres
                            </h3>
                            {loadingClosures ? (
                                <p className="text-sm text-slate-400">Cargando...</p>
                            ) : closures.length === 0 ? (
                                <p className="text-sm text-slate-400">Sin cierres registrados.</p>
                            ) : (
                                <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                                    {closures.map(c => {
                                        const m = members.find(x => x.id === c.user_id);
                                        return (
                                            <div key={c.id} className="p-3.5 flex items-center justify-between gap-3">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    {m && (
                                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-[10px] font-black shrink-0 border-2 border-white shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                                                            {(m.first_name?.[0] || '').toUpperCase()}{(m.last_name?.[0] || '').toUpperCase()}
                                                        </div>
                                                    )}
                                                    <div className="min-w-0">
                                                        <p className="text-sm font-bold text-slate-700 capitalize truncate">{c.member_name?.toLowerCase()}</p>
                                                        <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                                                            {c.closeout_month} · Cobrado {fmt(Number(c.total_charged))} · Saldado {fmt(Number(c.total_settled))}
                                                            {c.status === 'reversed' && ' · deshecho'}
                                                        </p>
                                                    </div>
                                                </div>
                                                {c.status === 'active' ? (
                                                    <button
                                                        onClick={() => handleReverse(c.id)}
                                                        disabled={reversingId === c.id}
                                                        className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black text-slate-600 hover:bg-slate-100 border border-slate-200 transition-all disabled:opacity-50"
                                                    >
                                                        <Undo2 className="w-3.5 h-3.5" /> Deshacer
                                                    </button>
                                                ) : (
                                                    <span className="shrink-0 flex items-center gap-1.5 text-[11px] font-black text-slate-400 uppercase tracking-widest">
                                                        <CheckCircle2 className="w-3.5 h-3.5" /> Deshecho
                                                    </span>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {showLinkPicker && (
                <LinkMemberModal
                    members={linkableMembers}
                    onClose={() => setShowLinkPicker(false)}
                    onPick={(id) => { setLinkedUserIds(prev => [...prev, id]); setShowLinkPicker(false); }}
                />
            )}

            {showSettleModal && statement && (
                <SettleModal
                    debts={statement.chargeableDebts}
                    savingsAvailable={statement.totals.totalSavingsAvailable}
                    initialSelected={settleChargeIds}
                    onClose={() => setShowSettleModal(false)}
                    onConfirm={(ids) => { setSettleChargeIds(ids); setShowSettleModal(false); }}
                />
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
