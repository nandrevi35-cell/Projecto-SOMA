'use client';

import React, { useState, useEffect } from 'react';
import { FileText, ChevronDown, ChevronRight, Calendar, DollarSign, User, ExternalLink, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { format, addMinutes } from 'date-fns';
import { es } from 'date-fns/locale';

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
    has_url?: boolean;
    url?: string; // Optional full URL for lazy loading
    raw_text?: string;
    allocations: VoucherAllocation[];
    charge_count: number;
}

interface VoucherHistoryProps {
    groupId: string;
    refreshTrigger: number;
    initialPeriod?: string;
}

export default function VoucherHistory({ groupId, refreshTrigger, initialPeriod }: VoucherHistoryProps) {
    const [vouchers, setVouchers] = useState<Voucher[]>([]);
    const [loading, setLoading] = useState(true);
    const [expandedVoucherId, setExpandedVoucherId] = useState<string | null>(null);
    const [selectedPeriod, setSelectedPeriod] = useState(initialPeriod || format(new Date(), 'yyyy-MM'));
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);

    // Cache for vouchers by period
    const vouchersCache = React.useRef<Record<string, Voucher[]>>({});

    useEffect(() => {
        if (!groupId) return;
        fetchVouchers(selectedPeriod);
    }, [groupId, refreshTrigger, selectedPeriod]);

    const getVoucherMonthKey = (voucher: Voucher) => {
        if (typeof voucher.date === 'string') {
            return voucher.date.substring(0, 7);
        }
        try {
            const d = new Date(voucher.date);
            if (!isNaN(d.getTime())) {
                const year = d.getUTCFullYear();
                const month = String(d.getUTCMonth() + 1).padStart(2, '0');
                return `${year}-${month}`;
            }
        } catch (e) { }
        return '';
    };

    const getTypeLabel = (type: string) => {
        switch (type?.toLowerCase()) {
            case 'adminfee': return 'Gestión';
            case 'fee': return 'Aporte';
            case 'agasajo': return 'Agasajo';
            default: return type;
        }
    };

    const filteredVouchers = React.useMemo(() => {
        return vouchers.filter(v => getVoucherMonthKey(v) === selectedPeriod);
    }, [vouchers, selectedPeriod]);

    const formatDateSafe = (dateStr: string) => {
        try {
            const [year, month, day] = dateStr.split('T')[0].split('-').map(Number);
            return format(new Date(year, month - 1, day), "d MMM yyyy", { locale: es });
        } catch (e) {
            return format(new Date(dateStr), "d MMM yyyy", { locale: es });
        }
    };

    const fetchVouchers = async (period: string) => {
        if (vouchersCache.current[period]) {
            setVouchers(vouchersCache.current[period]);
            setLoading(false);
            return;
        }

        setLoading(true);
        try {
            const res = await fetch(`/api/admin/charges/group/${groupId}/vouchers?period=${encodeURIComponent(period)}`);
            if (res.ok) {
                const data = await res.json();
                vouchersCache.current[period] = data;
                setVouchers(data);
            }
        } catch (error) {
            console.error('Error fetching vouchers:', error);
        } finally {
            setLoading(false);
        }
    };

    // Keep refreshTrigger functional by clearing cache
    useEffect(() => {
        if (refreshTrigger > 0) {
            vouchersCache.current = {};
            fetchVouchers(selectedPeriod);
        }
    }, [refreshTrigger]);

    const navigateMonth = (direction: 'prev' | 'next') => {
        const [year, month] = selectedPeriod.split('-').map(Number);
        const date = new Date(year, month - 1);
        if (direction === 'prev') {
            date.setMonth(date.getMonth() - 1);
        } else {
            date.setMonth(date.getMonth() + 1);
        }
        setSelectedPeriod(format(date, 'yyyy-MM'));
    };

    const toggleExpand = (id: string) => {
        setExpandedVoucherId(expandedVoucherId === id ? null : id);
    };

    const [loadingImageId, setLoadingImageId] = useState<string | null>(null);

    const handleViewImage = async (voucher: Voucher) => {
        if (voucher.url) {
            // If already loaded, just open it (assuming we might add a modal or something)
            window.open('', '_blank')?.document.write(`<img src="${voucher.url}" style="max-width: 100%;" />`);
            return;
        }

        setLoadingImageId(voucher.id);
        try {
            const res = await fetch(`/api/admin/charges/vouchers/${voucher.id}/url`);
            if (res.ok) {
                const data = await res.json();
                if (data.url) {
                    // Cache the URL in the local state for this specific voucher instance
                    setVouchers(prev => prev.map(v => v.id === voucher.id ? { ...v, url: data.url } : v));
                    // Also update cache
                    if (vouchersCache.current[selectedPeriod]) {
                        vouchersCache.current[selectedPeriod] = vouchersCache.current[selectedPeriod].map((v: any) =>
                            v.id === voucher.id ? { ...v, url: data.url } : v
                        );
                    }
                    window.open('', '_blank')?.document.write(`<img src="${data.url}" style="max-width: 100%;" />`);
                }
            }
        } catch (error) {
            console.error('Error fetching voucher image:', error);
        } finally {
            setLoadingImageId(null);
        }
    };

    const handleDelete = async (voucherId: string) => {
        setDeleting(true);
        try {
            const res = await fetch(`/api/admin/charges/voucher/${voucherId}`, {
                method: 'DELETE'
            });

            if (!res.ok) throw new Error('Error al eliminar el comprobante');

            toast.success('Comprobante eliminado y pagos revertidos');
            setDeleteConfirmId(null);
            fetchVouchers(selectedPeriod);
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

                {/* Period Selector */}
                <div className="flex items-center gap-2 bg-white border-2 border-slate-100 rounded-xl p-1 shadow-sm">
                    <button
                        onClick={() => navigateMonth('prev')}
                        className="p-1.5 hover:bg-slate-50 rounded-lg text-slate-400 hover:text-emerald-600 transition-colors"
                    >
                        <ChevronRight className="w-4 h-4 rotate-180" />
                    </button>
                    <span className="text-xs font-black text-slate-700 uppercase tracking-wider px-2 min-w-[120px] text-center">
                        {(() => {
                            const [year, month] = selectedPeriod.split('-').map(Number);
                            return format(new Date(year, month - 1, 1), "MMMM yyyy", { locale: es });
                        })()}
                    </span>
                    <button
                        onClick={() => navigateMonth('next')}
                        className="p-1.5 hover:bg-slate-50 rounded-lg text-slate-400 hover:text-emerald-600 transition-colors"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {filteredVouchers.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-100 p-8 text-center bg-slate-50/30">
                    <FileText className="w-10 h-10 text-slate-200 mx-auto mb-2" />
                    <p className="text-slate-400 text-sm font-medium">No se encontraron pagos para este mes</p>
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
                                    <div className={`w-10 h-10 rounded-full flex items-center justify-center ${voucher.has_url ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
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
                                                            <span className="font-semibold text-indigo-600">{getTypeLabel(alloc.charge_type)}</span>
                                                            <span>•</span>
                                                            <span className="font-mono">{alloc.period}</span>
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

                                        {voucher.has_url && (
                                            <div className="mt-4 pt-4 border-t border-slate-200/50">
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleViewImage(voucher);
                                                    }}
                                                    disabled={loadingImageId === voucher.id}
                                                    className="w-full py-2 bg-emerald-50 text-emerald-600 rounded-lg font-bold text-xs hover:bg-emerald-100 transition-colors flex items-center justify-center gap-2"
                                                >
                                                    {loadingImageId === voucher.id ? (
                                                        <div className="w-3 h-3 border-2 border-emerald-600/30 border-t-emerald-600 rounded-full animate-spin" />
                                                    ) : (
                                                        <FileText className="w-3.5 h-3.5" />
                                                    )}
                                                    VER IMAGEN DEL COMPROBANTE
                                                </button>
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
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8 border border-white/20 animate-in zoom-in-95 duration-200">
                        <div className="w-20 h-20 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-6 text-rose-500 ring-8 ring-rose-50/50">
                            <Trash2 className="w-10 h-10" />
                        </div>
                        <h3 className="text-2xl font-black text-slate-900 text-center mb-3">¿Eliminar Comprobante?</h3>
                        <p className="text-slate-500 text-center mb-8 leading-relaxed font-medium">
                            Esta acción es irreversible. Se revertirán todos los pagos asociados a este comprobante y los saldos de los socios volverán a estar pendientes.
                        </p>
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
