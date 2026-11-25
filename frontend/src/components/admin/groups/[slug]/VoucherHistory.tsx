'use client';

import React, { useState, useEffect } from 'react';
import { FileText, ChevronDown, ChevronRight, Calendar, DollarSign, User, ExternalLink, Trash2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { CONCEPTS, conceptKeyForCharge } from '@/lib/memberFinance';

interface VoucherAllocation {
    id: string;
    amount: number;
    charge_id: string;
    charge_type: string;
    period: string;
    member_name: string;
}

interface Voucher {
    id: string;
    amount: number;
    notes: string;
    date: string;
    created_at: string;
    transaction_id?: string;
    origin_name?: string;
    origin_account?: string;
    destination_name?: string;
    destination_account?: string;
    bank_name?: string;
    raw_text?: string;
    allocations: VoucherAllocation[];
    charge_count: number;
}

interface VoucherMetadata {
    regularizationPeriod?: string;
    regularizationChargeIds?: string[];
}

interface VoucherHistoryProps {
    groupId: string;
    refreshTrigger: number;
    // Borrar un voucher revierte cargos reales (vuelven a "pendiente") -- sin avisarle
    // al padre, la tabla de Deudas Pendientes de PagosTab (fees/members) quedaba
    // mostrando el estado viejo hasta recargar la página entera.
    onVoucherDeleted?: () => void;
}

// Motivo de borrado (Fase 8E) -- se le avisa al miembro afectado con este texto, así
// que conviene que sean opciones claras para quien las lee del otro lado.
const DELETE_REASON_OPTIONS = ['Comprobante duplicado', 'Comprobante ilegible o inválido', 'Error de registro', 'Otro motivo'];

// Debe coincidir con ChargesService.VOUCHER_HISTORY_GLOBAL_LIMIT (backend).
const VOUCHER_HISTORY_LIMIT = 300;

export default function VoucherHistory({ groupId, refreshTrigger, onVoucherDeleted }: VoucherHistoryProps) {
    const [vouchers, setVouchers] = useState<Voucher[]>([]);
    const [loading, setLoading] = useState(true);
    const [expandedVoucherId, setExpandedVoucherId] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [deleteReasonOption, setDeleteReasonOption] = useState(DELETE_REASON_OPTIONS[0]);
    const [deleteReasonCustom, setDeleteReasonCustom] = useState('');

    // Vista global (Fase: mover Eventos a Pagos) -- ya no se filtra por mes, el
    // backend (getVouchersByGroup) devuelve todo el historial del grupo ordenado por
    // fecha descendente cuando se omite `period`. La narrativa mensual vive ahora en
    // el panel de Eventos.
    useEffect(() => {
        if (!groupId) return;
        fetchVouchers();
    }, [groupId, refreshTrigger]);

    // Misma paleta categórica validada que ya usa el panel de usuario (lib/memberFinance
    // CONCEPTS) -- evita otra copia de la etiqueta/color por concepto, y de paso cubre
    // loan_capital/loan_interest/fine, que el mapeo anterior dejaba sin traducir.
    const getTypeLabel = (type: string) => CONCEPTS[conceptKeyForCharge(type)].label;

    const regularizationMetadata = (voucher: Voucher): VoucherMetadata => {
        try {
            const parsed = JSON.parse(voucher.notes || '{}');
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    };

    const isRegularizationAllocation = (voucher: Voucher, allocation: VoucherAllocation): boolean =>
        regularizationMetadata(voucher).regularizationChargeIds?.includes(allocation.charge_id) ?? false;

    const periodLabel = (period?: string): string => {
        if (!period) return '';
        const [year, month] = period.split('-');
        const names = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        return `${names[Number(month) - 1] || period} ${year || ''}`.trim();
    };

    const filteredVouchers = React.useMemo(() => {
        if (!searchQuery.trim()) return vouchers;
        const q = searchQuery.trim().toLowerCase();
        return vouchers.filter(v =>
            v.transaction_id?.toLowerCase().includes(q) ||
            v.bank_name?.toLowerCase().includes(q) ||
            v.origin_name?.toLowerCase().includes(q) ||
            v.allocations?.some(a => a.member_name?.toLowerCase().includes(q))
        );
    }, [vouchers, searchQuery]);

    const formatDateSafe = (dateStr: string) => {
        try {
            const [year, month, day] = dateStr.split('T')[0].split('-').map(Number);
            return format(new Date(year, month - 1, day), "d MMM yyyy", { locale: es });
        } catch (e) {
            return format(new Date(dateStr), "d MMM yyyy", { locale: es });
        }
    };

    const fetchVouchers = async () => {
        setLoading(true);
        try {
            const res = await fetch(`/api/admin/charges/group/${groupId}/vouchers`);
            if (res.ok) {
                const data = await res.json();
                setVouchers(data);
            }
        } catch (error) {
            console.error('Error fetching vouchers:', error);
        } finally {
            setLoading(false);
        }
    };

    const toggleExpand = (id: string) => {
        setExpandedVoucherId(expandedVoucherId === id ? null : id);
    };

    const handleDelete = async (voucherId: string) => {
        setDeleting(true);
        try {
            const reason = deleteReasonOption === 'Otro motivo' ? (deleteReasonCustom.trim() || 'Otro motivo') : deleteReasonOption;
            const res = await fetch(`/api/admin/charges/voucher/${voucherId}`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason }),
            });

            if (!res.ok) throw new Error('Error al eliminar el comprobante');

            toast.success('Comprobante eliminado y pagos revertidos');
            setDeleteConfirmId(null);
            setDeleteReasonOption(DELETE_REASON_OPTIONS[0]);
            setDeleteReasonCustom('');
            fetchVouchers();
            if (onVoucherDeleted) onVoucherDeleted();
        } catch (error) {
            console.error('Error deleting voucher:', error);
            toast.error('Error al eliminar el comprobante');
        } finally {
            setDeleting(false);
        }
    };

    if (loading && vouchers.length === 0) {
        return <div className="p-8 text-center text-slate-400">Cargando historial...</div>;
    }

    if (vouchers.length === 0) {
        return (
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-8 text-center">
                <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <p className="text-slate-500 font-medium">No hay historial de pagos registrados</p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <h3 className="text-lg font-bold text-slate-700 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-emerald-600" />
                    Historial de Comprobantes
                    <span className="text-[10px] bg-slate-100 text-slate-400 px-1.5 py-0.5 rounded ml-1 font-mono uppercase">
                        Total: {vouchers.length}
                    </span>
                </h3>

                <div className="relative w-full sm:w-72">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                        type="text"
                        placeholder="Buscar por miembro, N° o banco..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-white border-2 border-slate-100 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all shadow-sm"
                    />
                </div>
            </div>

            {vouchers.length >= VOUCHER_HISTORY_LIMIT && (
                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                    Mostrando los {VOUCHER_HISTORY_LIMIT} comprobantes más recientes. Si buscás uno más antiguo y no aparece, probá un término de búsqueda más específico.
                </p>
            )}

            {filteredVouchers.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-100 p-8 text-center bg-slate-50/30">
                    <FileText className="w-10 h-10 text-slate-200 mx-auto mb-2" />
                    <p className="text-slate-400 text-sm font-medium">No se encontraron comprobantes con esa búsqueda</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredVouchers.map((voucher) => (
                        <div key={voucher.id} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden transition-all hover:shadow-md">
                            {/* Header */}
                            <div
                                onClick={() => toggleExpand(voucher.id)}
                                className="p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50/50 transition-colors"
                            >
                                <div className="flex items-center gap-4">
                                    <div className="w-10 h-10 rounded-full flex items-center justify-center bg-slate-100 text-slate-500">
                                        <FileText className="w-5 h-5" />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <p className="font-bold text-slate-800 text-lg">
                                                ${Number(voucher.amount).toFixed(2)}
                                            </p>
                                            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium uppercase tracking-wide">
                                                {voucher.charge_count} item{Number(voucher.charge_count) !== 1 ? 's' : ''}
                                            </span>
                                        </div>
                                        {voucher.allocations?.length > 0 && (
                                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                                                {Array.from(new Set(voucher.allocations.map(a => conceptKeyForCharge(a.charge_type)))).map(key => (
                                                    <span
                                                        key={key}
                                                        style={{ backgroundColor: `${CONCEPTS[key].color}1a`, color: CONCEPTS[key].color }}
                                                        className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                                                    >
                                                        {CONCEPTS[key].short}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                        <div className="flex items-center gap-3 text-sm text-slate-500 mt-1">
                                            <div className="flex items-center gap-1">
                                                <Calendar className="w-3.5 h-3.5" />
                                                {formatDateSafe(voucher.date)}
                                            </div>
                                            {voucher.transaction_id && (
                                                <span className="text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-600 font-mono">
                                                    #{voucher.transaction_id}
                                                </span>
                                            )}
                                            {voucher.origin_name && (
                                                <span className="text-xs truncate max-w-[150px]">
                                                    {voucher.origin_name}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-3">
                                    {expandedVoucherId === voucher.id ? (
                                        <ChevronDown className="w-5 h-5 text-slate-400" />
                                    ) : (
                                        <ChevronRight className="w-5 h-5 text-slate-400" />
                                    )}
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setDeleteReasonOption(DELETE_REASON_OPTIONS[0]);
                                            setDeleteReasonCustom('');
                                            setDeleteConfirmId(voucher.id);
                                        }}
                                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-full transition-colors z-10"
                                        title="Eliminar comprobante"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            {/* Expanded Content */}
                            {expandedVoucherId === voucher.id && (
                                <div className="border-t border-slate-100 bg-slate-50/50 p-4">
                                    <div className="space-y-2">
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 px-2">Detalle de Asignación</p>
                                        {voucher.allocations?.map((alloc) => (
                                            <div key={alloc.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-white/80 transition-colors">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-full bg-white border border-slate-100 flex items-center justify-center text-slate-400 shadow-sm">
                                                        <User className="w-4 h-4" />
                                                    </div>
                                                    <div>
                                                        <p className="text-sm font-bold text-slate-700">{alloc.member_name}</p>
                                                        <p className="text-xs text-slate-500 flex items-center gap-1">
                                                            <span className="font-semibold text-indigo-600">{isRegularizationAllocation(voucher, alloc) ? 'Regularización de capital' : getTypeLabel(alloc.charge_type)}</span>
                                                            <span>•</span>
                                                            <span className={isRegularizationAllocation(voucher, alloc) ? 'font-semibold text-violet-600' : 'font-mono'}>
                                                                {isRegularizationAllocation(voucher, alloc)
                                                                    ? `Regularización de ${periodLabel(regularizationMetadata(voucher).regularizationPeriod)}`
                                                                    : alloc.period}
                                                            </span>
                                                        </p>
                                                    </div>
                                                </div>
                                                <p className="font-bold text-slate-700 text-sm">
                                                    ${Number(alloc.amount).toFixed(2)}
                                                </p>
                                            </div>
                                        ))}

                                        {/* Voucher Metadata */}
                                        {(voucher.origin_account || voucher.destination_name || voucher.bank_name) && (
                                            <div className="mt-4 pt-4 border-t border-slate-200/50 grid grid-cols-2 gap-4 text-xs">
                                                {voucher.bank_name && (
                                                    <div>
                                                        <span className="block text-slate-400 font-bold mb-1">Banco</span>
                                                        <span className="text-slate-700">{voucher.bank_name}</span>
                                                    </div>
                                                )}
                                                {voucher.origin_account && (
                                                    <div>
                                                        <span className="block text-slate-400 font-bold mb-1">Cuenta Origen</span>
                                                        <span className="text-slate-700 font-mono">{voucher.origin_account}</span>
                                                    </div>
                                                )}
                                                {voucher.destination_name && (
                                                    <div>
                                                        <span className="block text-slate-400 font-bold mb-1">Destino</span>
                                                        <span className="text-slate-700">{voucher.destination_name}</span>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Custom Delete Confirmation Modal */}
            {deleteConfirmId && (
                <div className="soma-sheet fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8 border border-white/20 animate-in zoom-in-95 duration-200">
                        <div className="w-20 h-20 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-6 text-rose-500 ring-8 ring-rose-50/50">
                            <Trash2 className="w-10 h-10" />
                        </div>
                        <h3 className="text-2xl font-black text-slate-900 text-center mb-3">¿Eliminar Comprobante?</h3>
                        <p className="text-slate-500 text-center mb-6 leading-relaxed font-medium">
                            Esta acción es irreversible. Se revertirán todos los pagos asociados a este comprobante y los saldos de los socios volverán a estar pendientes. Se le avisará al socio afectado por WhatsApp con el motivo.
                        </p>

                        <div className="mb-6 text-left">
                            <label className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-2">Motivo</label>
                            <div className="grid grid-cols-2 gap-2 mb-2">
                                {DELETE_REASON_OPTIONS.map((opt) => (
                                    <button
                                        key={opt}
                                        type="button"
                                        onClick={() => setDeleteReasonOption(opt)}
                                        className={`px-3 py-2 rounded-xl text-xs font-bold text-left transition-all ${deleteReasonOption === opt
                                            ? 'bg-rose-500 text-white shadow-sm'
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                            }`}
                                    >
                                        {opt}
                                    </button>
                                ))}
                            </div>
                            {deleteReasonOption === 'Otro motivo' && (
                                <input
                                    type="text"
                                    value={deleteReasonCustom}
                                    onChange={(e) => setDeleteReasonCustom(e.target.value)}
                                    placeholder="Describe el motivo..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-rose-200"
                                />
                            )}
                        </div>

                        <div className="flex gap-4">
                            <button
                                onClick={() => setDeleteConfirmId(null)}
                                disabled={deleting}
                                className="flex-1 py-4 bg-slate-100 text-slate-600 font-black rounded-2xl hover:bg-slate-200 transition-all active:scale-95 disabled:opacity-50"
                            >
                                CANCELAR
                            </button>
                            <button
                                onClick={() => handleDelete(deleteConfirmId)}
                                disabled={deleting}
                                className="flex-1 py-4 bg-rose-500 text-white font-black rounded-2xl hover:bg-rose-600 shadow-xl shadow-rose-200 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                {deleting ? (
                                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                ) : 'ELIMINAR'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
