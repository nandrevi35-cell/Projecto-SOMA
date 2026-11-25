import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, Clock, AlertTriangle, Receipt, ZoomIn, Landmark, FileText, Building2, ArrowRight } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import { calculateFine, checkOverdue, computeLoanSplit } from '@/utils/financialUtils';
import { loanBorderColor } from './loanColor';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

interface CellDetailPopoverProps {
    isOpen: boolean;
    onClose: () => void;
    memberId: string | null;
    memberName: string;
    monthIndex: number;    // 0-11
    year: number;
    fees: Fee[];
    chargeTypes: string[];
    conceptLabel: string;
    groupConfig: any;
    currentTime: Date;
    loans?: any[];
}

const loanIdOf = (fee: Fee): string | undefined =>
    (fee as any).loan_id || fee.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1] || undefined;

const typeLabel = (fee: Fee): string => {
    switch (fee.type) {
        case 'fee': case 'Cuota': return 'Aporte';
        case 'agasajo': case 'Agasajo': return 'Agasajo';
        case 'adminFee': case 'admin_fee': case 'Gestión': return 'Gestión';
        case 'loan_capital': return 'Capital de préstamo';
        case 'loan_interest': return 'Interés de préstamo';
        case 'loan_payment': return 'Cuota de préstamo';
        case 'extra_activity': return fee.notes?.split('(')[0]?.trim() || 'Actividad extra';
        case 'fine': return 'Multa';
        default: return fee.type;
    }
};

const cuotaTag = (fee: Fee): string | null => {
    const m = fee.notes?.match(/(?:Cuota|Capital|Interés)\s+(\d+)\/(\d+)/);
    return m ? `${m[1]}/${m[2]}` : null;
};

export default function CellDetailPopover({
    isOpen, onClose, memberId, memberName, monthIndex, year, fees, chargeTypes, conceptLabel, groupConfig, currentTime, loans = [],
}: CellDetailPopoverProps) {
    const [lightbox, setLightbox] = useState<string | null>(null);

    const loansMap = useMemo(() => new Map(loans.map((l: any) => [l.id, l])), [loans]);
    const userActiveLoanMap = useMemo(() => {
        const m = new Map();
        loans.forEach((l: any) => { if (l.status === 'active' || l.status === 'approved') m.set(l.user_id, l); });
        return m;
    }, [loans]);

    const items = useMemo(() => {
        if (!memberId) return [];
        const typeSet = new Set(chargeTypes);
        const targetMonth = monthIndex + 1;
        return fees
            .filter((f) => {
                if (f.user_id !== memberId || !typeSet.has(f.type) || !f.period) return false;
                const [py, pm] = f.period.split(':')[0].split('-').map(Number);
                return py === year && pm === targetMonth;
            })
            .map((f) => {
                const amount = Number(f.amount);
                // Cargo type='fine' (multa congelada): su monto ES la multa, no base.
                if (f.type === 'fine') {
                    const paid = Math.min(amount, Number(f.paid_amount || 0));
                    const owed = Math.max(0, amount - paid);
                    return { fee: f, amount, paidBase: 0, pendingBase: 0, finePaid: paid, fineLive: owed, status: (owed <= 0.009 ? 'paid' : 'overdue') as 'paid' | 'overdue', loanId: undefined as string | undefined };
                }
                const finePaid = Number(f.fine_amount || 0);
                // Respetar status='paid': la base está cubierta aunque el reparto
                // capital/interés de la cuota haya quedado desbalanceado (ver AnnualMatrix).
                const isPaid = f.status === 'paid';
                const paidBase = isPaid ? amount : Math.max(0, Number(f.paid_amount || 0) - finePaid);
                const pendingBase = isPaid ? 0 : Math.max(0, amount - paidBase);
                let fineLive = 0;
                if (!isPaid && checkOverdue(f, currentTime)) {
                    let base = amount;
                    if (f.type === 'loan_payment' || f.type === 'loan_interest') {
                        const lid = loanIdOf(f);
                        const loan = lid ? loansMap.get(lid) : userActiveLoanMap.get(f.user_id);
                        if (loan && Number(loan.amount) > 0) base = computeLoanSplit(loan).interestPerMonth;
                    }
                    fineLive = calculateFine(base, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
                }
                const status: 'paid' | 'partial' | 'pending' | 'overdue' =
                    isPaid ? 'paid' : fineLive > 0 ? 'overdue' : paidBase > 0.009 ? 'partial' : 'pending';
                return { fee: f, amount, paidBase, pendingBase, finePaid, fineLive, status, loanId: loanIdOf(f) };
            })
            .sort((a, b) => a.fee.type.localeCompare(b.fee.type));
    }, [fees, memberId, chargeTypes, monthIndex, year, currentTime, groupConfig, loansMap, userActiveLoanMap]);

    // Vouchers únicos (por url o id) a lo largo de los cargos de la celda.
    const vouchers = useMemo(() => {
        const seen = new Map<string, any>();
        items.forEach(({ fee }) => {
            (fee.vouchers || []).forEach((v: any) => {
                const key = v.id || v.voucher_url || v.transaction_id || JSON.stringify(v);
                if (!seen.has(key)) seen.set(key, v);
            });
            if (fee.voucher_url && !Array.from(seen.values()).some((v: any) => v.voucher_url === fee.voucher_url)) {
                const key = 'url:' + fee.voucher_url;
                if (!seen.has(key)) seen.set(key, { voucher_url: fee.voucher_url });
            }
        });
        return Array.from(seen.values());
    }, [items]);

    if (!isOpen || !memberId || typeof document === 'undefined') return null;

    const totalPaid = items.reduce((s, i) => s + i.paidBase, 0);
    const totalPending = items.reduce((s, i) => s + i.pendingBase + i.fineLive, 0);
    const totalFine = items.reduce((s, i) => s + i.finePaid + i.fineLive, 0);

    const statusPill = (st: string) => {
        const map: Record<string, { cls: string; label: string; icon: any }> = {
            paid: { cls: 'bg-emerald-50 text-emerald-700 border-emerald-100', label: 'Pagado', icon: CheckCircle2 },
            partial: { cls: 'bg-amber-50 text-amber-700 border-amber-100', label: 'Parcial', icon: Clock },
            pending: { cls: 'bg-slate-50 text-slate-500 border-slate-200', label: 'Pendiente', icon: Clock },
            overdue: { cls: 'bg-rose-50 text-rose-700 border-rose-100', label: 'Vencido', icon: AlertTriangle },
        };
        const c = map[st] || map.pending;
        const Icon = c.icon;
        return (
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wide border ${c.cls}`}>
                <Icon className="w-3 h-3" /> {c.label}
            </span>
        );
    };

    const imgUrl = (v: any) => v.voucher_url || v.url || v.image_url;

    // Portal a document.body: evita que el modal padre (con backdrop-blur/scroll) capture
    // el posicionamiento `fixed` y lo empuje "hacia arriba" cuando el socio está abajo.
    return createPortal(
        <>
            <div className="soma-sheet fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[70] flex items-center justify-center p-4" onClick={onClose}>
                <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[85vh] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
                    {/* Header */}
                    <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-3">
                        <div>
                            <p className="text-[11px] font-black text-emerald-600 uppercase tracking-widest">{conceptLabel}</p>
                            <h3 className="text-lg font-black text-slate-800 capitalize leading-tight">{memberName.toLowerCase()}</h3>
                            <p className="text-xs font-bold text-slate-400 mt-0.5">{MONTHS[monthIndex]} {year}</p>
                        </div>
                        <button onClick={onClose} className="p-2 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-all shrink-0">
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    {/* Resumen */}
                    <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/50">
                        <div className="p-3 text-center">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Pagado</p>
                            <p className="text-base font-black text-emerald-700 tabular-nums">${totalPaid.toFixed(2)}</p>
                        </div>
                        <div className="p-3 text-center">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Pendiente</p>
                            <p className={`text-base font-black tabular-nums ${totalPending > 0.009 ? 'text-rose-600' : 'text-slate-300'}`}>${totalPending.toFixed(2)}</p>
                        </div>
                        <div className="p-3 text-center">
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Multa</p>
                            <p className={`text-base font-black tabular-nums ${totalFine > 0.009 ? 'text-rose-500' : 'text-slate-300'}`}>${totalFine.toFixed(2)}</p>
                        </div>
                    </div>

                    {/* Cargos */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-2">
                        {items.length === 0 ? (
                            <p className="text-center text-slate-400 font-bold py-8">Sin cargos este mes</p>
                        ) : items.map(({ fee, amount, paidBase, pendingBase, finePaid, fineLive, status, loanId }) => {
                            const isLoan = fee.type.startsWith('loan_');
                            const tag = cuotaTag(fee);
                            const fine = finePaid + fineLive;
                            return (
                                <div key={fee.id} className={`rounded-2xl border border-slate-200 p-3.5 ${isLoan && loanId ? `border-l-4 ${loanBorderColor(loanId)}` : ''}`}>
                                    <div className="flex items-center justify-between gap-2 mb-2">
                                        <div className="flex items-center gap-2 min-w-0">
                                            {isLoan ? <Landmark className="w-4 h-4 text-slate-400 shrink-0" /> : <FileText className="w-4 h-4 text-slate-400 shrink-0" />}
                                            <span className="font-bold text-slate-800 text-sm truncate">{typeLabel(fee)}</span>
                                            {tag && <span className="text-[10px] font-black text-indigo-500 bg-indigo-50 px-1.5 py-0.5 rounded shrink-0">Cuota {tag}</span>}
                                        </div>
                                        {statusPill(status)}
                                    </div>
                                    <div className="flex items-center gap-4 text-xs">
                                        <span className="text-slate-500 font-bold">Monto: <span className="text-slate-800 font-black tabular-nums">${amount.toFixed(2)}</span></span>
                                        {paidBase > 0.009 && <span className="text-emerald-600 font-bold tabular-nums">Pagado ${paidBase.toFixed(2)}</span>}
                                        {pendingBase > 0.009 && <span className="text-rose-500 font-bold tabular-nums">Falta ${pendingBase.toFixed(2)}</span>}
                                        {fine > 0.009 && <span className="text-rose-500 font-black tabular-nums">Multa +${fine.toFixed(2)}</span>}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Comprobante(s) */}
                    {vouchers.length > 0 && (
                        <div className="border-t border-slate-100 p-4 space-y-2 bg-slate-50/40">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                <Receipt className="w-3.5 h-3.5" /> Comprobante{vouchers.length > 1 ? 's' : ''}
                            </p>
                            {vouchers.map((v, idx) => {
                                const url = imgUrl(v);
                                return (
                                    <div key={idx} className="flex items-center gap-3 bg-white rounded-2xl border border-slate-200 p-2.5">
                                        {url ? (
                                            <button onClick={() => setLightbox(url)} className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 shrink-0 group/thumb" title="Ver comprobante completo">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img src={url} alt="Comprobante" className="w-full h-full object-cover" />
                                                <div className="absolute inset-0 bg-black/0 group-hover/thumb:bg-black/40 flex items-center justify-center transition-all">
                                                    <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover/thumb:opacity-100 transition-opacity" />
                                                </div>
                                            </button>
                                        ) : (
                                            <div className="w-14 h-14 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                                                <Receipt className="w-5 h-5 text-slate-300" />
                                            </div>
                                        )}
                                        <div className="min-w-0 flex-1 text-xs">
                                            {v.transaction_id && <p className="font-black text-slate-800 truncate">N° {v.transaction_id}</p>}
                                            {v.bank_name && <p className="text-slate-500 font-bold flex items-center gap-1"><Building2 className="w-3 h-3" />{v.bank_name}</p>}
                                            {(v.origin_name || v.destination_name) && (
                                                <p className="text-slate-400 font-medium flex items-center gap-1 truncate">
                                                    <span className="truncate">{v.origin_name || '—'}</span>
                                                    <ArrowRight className="w-3 h-3 shrink-0" />
                                                    <span className="truncate">{v.destination_name || '—'}</span>
                                                </p>
                                            )}
                                            {v.amount != null && <p className="text-emerald-700 font-black tabular-nums">${Number(v.amount).toFixed(2)}</p>}
                                            {!v.transaction_id && !v.bank_name && url && <p className="text-slate-400 font-bold">Ver imagen del comprobante</p>}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* Lightbox de la imagen del comprobante */}
            {lightbox && (
                <div className="fixed inset-0 bg-black/80 z-[80] flex items-center justify-center p-6" onClick={() => setLightbox(null)}>
                    <button onClick={() => setLightbox(null)} className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all">
                        <X className="w-6 h-6" />
                    </button>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={lightbox} alt="Comprobante" className="max-w-full max-h-full object-contain rounded-lg" onClick={(e) => e.stopPropagation()} />
                </div>
            )}
        </>,
        document.body
    );
}
