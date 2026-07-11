"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { UserMinus, Search, Undo2, CheckCircle2, AlertTriangle, Wallet, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { Member } from '@/app/admin/groups/[slug]/types';

interface CloseoutTabProps {
    groupId: string;
    members: Member[];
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

export default function CloseoutTab({ groupId, members, currentTime, getAvatarColor, fetchFees }: CloseoutTabProps) {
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

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Selector de miembro */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 lg:col-span-1">
                <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2">
                    <UserMinus className="w-4 h-4 text-red-500" /> Cierre de Cuenta
                </h3>
                <div className="relative mb-3">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Buscar socio..."
                        className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm"
                    />
                </div>
                <div className="space-y-1 max-h-[420px] overflow-y-auto">
                    {filteredMembers.map(m => (
                        <button
                            key={m.id}
                            onClick={() => setSelectedMemberId(m.id)}
                            className={`w-full text-left px-3 py-2 rounded-lg flex items-center gap-2 text-sm transition-colors ${selectedMemberId === m.id ? 'bg-emerald-50 border border-emerald-300' : 'hover:bg-slate-50 border border-transparent'}`}
                        >
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-white ${getAvatarColor(m.first_name, m.last_name)}`}>
                                {(m.first_name?.[0] || '').toUpperCase()}{(m.last_name?.[0] || '').toUpperCase()}
                            </div>
                            <span className="capitalize flex-1">{displayName(m)}</span>
                            {m.is_closed && <span className="text-[10px] font-bold text-red-500 bg-red-50 px-1.5 py-0.5 rounded">Cerrado</span>}
                        </button>
                    ))}
                </div>
            </div>

            {/* Panel principal */}
            <div className="lg:col-span-2 space-y-6">
                {!selectedMember ? (
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center text-slate-400">
                        Selecciona un socio para simular su cierre de cuenta.
                    </div>
                ) : (
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
                        <div className="flex items-center justify-between mb-4">
                            <h4 className="font-bold text-slate-800 capitalize">{displayName(selectedMember)}</h4>
                            {selectedMember.is_closed && (
                                <span className="text-xs font-bold text-red-600 bg-red-50 px-2 py-1 rounded-full">Ya tiene un cierre activo</span>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-3 mb-4">
                            <div>
                                <label className="text-xs font-bold text-slate-500 uppercase">Mes de cierre</label>
                                <input
                                    type="month"
                                    value={closeoutMonth}
                                    onChange={e => setCloseoutMonth(e.target.value)}
                                    className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-500 uppercase">Ahorro vinculado</label>
                                <button
                                    onClick={() => setShowLinkPicker(true)}
                                    className="w-full mt-1 px-3 py-2 border border-dashed border-slate-300 rounded-lg text-sm text-slate-500 hover:border-emerald-400 hover:text-emerald-600 flex items-center gap-2 justify-center"
                                >
                                    <Users className="w-4 h-4" /> Vincular miembro ({linkedUserIds.length})
                                </button>
                            </div>
                        </div>

                        {linkedUserIds.length > 0 && (
                            <div className="flex flex-wrap gap-2 mb-4">
                                {linkedUserIds.map(id => {
                                    const m = members.find(x => x.id === id);
                                    if (!m) return null;
                                    return (
                                        <span key={id} className="text-xs bg-slate-100 rounded-full px-3 py-1 flex items-center gap-1 capitalize">
                                            {displayName(m)}
                                            <button onClick={() => setLinkedUserIds(prev => prev.filter(x => x !== id))}>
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
                            className="w-full py-2.5 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 disabled:opacity-50 mb-4"
                        >
                            {loadingStatement ? 'Calculando...' : 'Simular estado de cuenta'}
                        </button>

                        {statement && (
                            <div className="space-y-4">
                                <div className="grid grid-cols-3 gap-3 text-center">
                                    <div className="bg-red-50 rounded-xl p-3">
                                        <div className="text-[11px] font-bold text-red-500 uppercase">Se cobra</div>
                                        <div className="text-lg font-bold text-red-700">{fmt(statement.totals.totalChargeable)}</div>
                                    </div>
                                    <div className="bg-slate-100 rounded-xl p-3">
                                        <div className="text-[11px] font-bold text-slate-500 uppercase">Se omite</div>
                                        <div className="text-lg font-bold text-slate-600">{statement.omittedChargeIds.length} cuota(s)</div>
                                    </div>
                                    <div className="bg-emerald-50 rounded-xl p-3">
                                        <div className="text-[11px] font-bold text-emerald-600 uppercase">Ahorro disponible</div>
                                        <div className="text-lg font-bold text-emerald-700">{fmt(statement.totals.totalSavingsAvailable)}</div>
                                    </div>
                                </div>

                                {statement.consolidatedCapitals.filter(c => c.totalAmount > 0).map(c => (
                                    <div key={c.loanId} className="text-xs bg-amber-50 border border-amber-200 rounded-lg p-3 text-amber-800">
                                        Capital de préstamo pendiente consolidado en una sola cuota de {fmt(c.totalAmount)} ({c.supersededChargeIds.length} cuotas futuras). Se comporta como el agasajo: arrastra mes a mes y admite abonos parciales, sin multa.
                                    </div>
                                ))}

                                {statement.chargeableDebts.length > 0 && (
                                    <div>
                                        <div className="text-xs font-bold text-slate-500 uppercase mb-2">Elige qué saldar con el ahorro disponible</div>
                                        <div className="space-y-1 max-h-56 overflow-y-auto">
                                            {statement.chargeableDebts.map(d => (
                                                <label key={d.chargeId} className="flex items-center gap-2 text-sm px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={settleChargeIds.includes(d.chargeId)}
                                                        onChange={() => toggleSettle(d.chargeId)}
                                                    />
                                                    <span className="flex-1">{d.label}</span>
                                                    <span className="font-mono text-slate-600">{fmt(d.outstanding)}</span>
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {simulation && (
                                    <div className="bg-slate-50 rounded-xl p-4 text-sm space-y-1">
                                        <div className="flex justify-between"><span>Cubierto con ahorro</span><span className="font-bold text-emerald-600">{fmt(simulation.covered)}</span></div>
                                        <div className="flex justify-between"><span>Queda pendiente</span><span className="font-bold text-red-600">{fmt(simulation.stillOwed)}</span></div>
                                        <div className="flex justify-between"><span>Ahorro sobrante (a devolver)</span><span className="font-bold text-slate-700">{fmt(simulation.leftoverSavings)}</span></div>
                                    </div>
                                )}

                                <button
                                    onClick={() => setShowConfirm(true)}
                                    className="w-full py-2.5 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 flex items-center justify-center gap-2"
                                >
                                    <CheckCircle2 className="w-4 h-4" /> Confirmar cierre de cuenta
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* Historial */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
                    <h4 className="font-bold text-slate-800 mb-3">Historial de cierres</h4>
                    {loadingClosures ? (
                        <div className="text-sm text-slate-400">Cargando...</div>
                    ) : closures.length === 0 ? (
                        <div className="text-sm text-slate-400">Sin cierres registrados.</div>
                    ) : (
                        <div className="space-y-2">
                            {closures.map(c => (
                                <div key={c.id} className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-100">
                                    <div>
                                        <div className="font-medium text-sm capitalize">{c.member_name?.toLowerCase()}</div>
                                        <div className="text-xs text-slate-400">
                                            {c.closeout_month} · Cobrado {fmt(Number(c.total_charged))} · Saldado {fmt(Number(c.total_settled))}
                                            {c.status === 'reversed' && <span className="ml-2 text-slate-400">(deshecho)</span>}
                                        </div>
                                    </div>
                                    {c.status === 'active' ? (
                                        <button
                                            onClick={() => handleReverse(c.id)}
                                            disabled={reversingId === c.id}
                                            className="text-xs font-bold text-slate-500 hover:text-red-600 flex items-center gap-1 disabled:opacity-50"
                                        >
                                            <Undo2 className="w-3.5 h-3.5" /> Deshacer
                                        </button>
                                    ) : (
                                        <span className="text-xs text-slate-300">Deshecho</span>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {showLinkPicker && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-slate-900/40" onClick={() => setShowLinkPicker(false)} />
                    <div className="relative bg-white rounded-2xl shadow-2xl p-5 w-full max-w-sm max-h-[70vh] overflow-y-auto">
                        <div className="flex items-center justify-between mb-3">
                            <h4 className="font-bold text-slate-800">Vincular ahorro de otro miembro</h4>
                            <button onClick={() => setShowLinkPicker(false)}><X className="w-4 h-4" /></button>
                        </div>
                        <div className="space-y-1">
                            {linkableMembers.map(m => (
                                <button
                                    key={m.id}
                                    onClick={() => { setLinkedUserIds(prev => [...prev, m.id]); setShowLinkPicker(false); }}
                                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50 text-sm capitalize flex items-center gap-2"
                                >
                                    <Wallet className="w-3.5 h-3.5 text-emerald-500" /> {displayName(m)}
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
