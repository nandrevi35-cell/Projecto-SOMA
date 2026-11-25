"use client";

import { Users, ChevronRight, ChevronDown, CheckCircle2, Search, Calendar, Check, Pencil } from 'lucide-react';
import { Fee, Member } from '@/app/admin/groups/[slug]/types';
import type { Dispatch, SetStateAction } from 'react';
import type { PendingReceiptDetail, PaymentAllocation } from './paymentPanelShared';

export function PaymentPanelBody({
  allocations,
  clearActiveReceipt,
  confirmEdit,
  currentPeriod,
  editAmount,
  editingFeeId,
  expandedPeriods,
  filteredMembers,
  formatPeriodLabel,
  getFamilyInfo,
  getMemberFullName,
  getMemberInitials,
  getMemberShortName,
  getTypeLabel,
  loadPendingReceipts,
  paymentBudget,
  remaining,
  searchQuery,
  selectedData,
  selectedMemberId,
  setEditAmount,
  setEditingFeeId,
  setSearchQuery,
  setSelectedMemberId,
  startEdit,
  toggleAllocation,
  togglePeriod,
  totalAllocated,
}: {
  allocations: Record<string, PaymentAllocation>;
  clearActiveReceipt: () => void;
  confirmEdit: (feeId: string) => void;
  currentPeriod: string;
  editAmount: string;
  editingFeeId: string | null;
  expandedPeriods: Set<string>;
  filteredMembers: Member[];
  formatPeriodLabel: (period: string) => string;
  getFamilyInfo: (member: Member) => { isHead: boolean; dependents: Member[]; head: Member | null | undefined; hasFamily: boolean; };
  getMemberFullName: (member: Member | undefined) => string;
  getMemberInitials: (member: Member | undefined) => string;
  getMemberShortName: (member: Member | undefined) => string;
  getTypeLabel: (type: string) => string;
  loadPendingReceipts: (memberId: string) => Promise<PendingReceiptDetail[]>;
  paymentBudget: number;
  remaining: number;
  searchQuery: string;
  selectedData: { familyMembers: Member[]; periodGroups: { period: string; charges: { fee: Fee; member: Member | undefined; pending: number; fine: number; totalWithFine: number; }[]; total: number; }[]; } | null;
  selectedMemberId: string | null;
  setEditAmount: Dispatch<SetStateAction<string>>;
  setEditingFeeId: Dispatch<SetStateAction<string | null>>;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  setSelectedMemberId: Dispatch<SetStateAction<string | null>>;
  startEdit: (feeId: string) => void;
  toggleAllocation: (feeId: string, maxAmount: number) => void;
  togglePeriod: (period: string) => void;
  totalAllocated: number;
}) {
  return (
    <div className="flex-1 overflow-y-auto">
        {!selectedMemberId ? (
            /* === ALL MEMBERS LIST === */
            <div>
                <div className="p-5 border-b border-slate-50">
                    <div className="relative">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-300" />
                        <input
                            type="text"
                            placeholder="Buscar miembro..."
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-base font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-300 placeholder:text-slate-300"
                        />
                    </div>
                </div>

                <div className="divide-y divide-slate-50">
                    {filteredMembers.map(member => {
                        const { hasFamily, dependents, head } = getFamilyInfo(member);
                        return (
                            <button
                                key={member.id}
                                onClick={() => { setSelectedMemberId(member.id); clearActiveReceipt(); loadPendingReceipts(member.id); }}
                                className="w-full px-6 py-4 flex items-center gap-4 hover:bg-emerald-50/40 transition-all text-left group"
                            >
                                <div className="relative flex-shrink-0">
                                    <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-sm font-black text-slate-500 group-hover:bg-emerald-100 group-hover:text-emerald-700 transition-colors">
                                        {getMemberInitials(member)}
                                    </div>
                                    {hasFamily && (
                                        <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-blue-500 rounded-full flex items-center justify-center">
                                            <Users className="w-2.5 h-2.5 text-white" />
                                        </div>
                                    )}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-base font-bold text-slate-800 truncate">
                                        {getMemberFullName(member)}
                                    </p>
                                    {hasFamily && (
                                        <p className="text-xs text-blue-500 font-bold mt-0.5">
                                            {dependents.length > 0
                                                ? `👑 Cabeza · ${dependents.length} vinculado${dependents.length > 1 ? 's' : ''}`
                                                : `👤 Vinculado a ${getMemberShortName(head ?? undefined)}`
                                            }
                                        </p>
                                    )}
                                </div>
                                <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-emerald-500 transition-colors flex-shrink-0" />
                            </button>
                        );
                    })}
                    {filteredMembers.length === 0 && (
                        <div className="py-16 text-center">
                            <p className="text-base text-slate-400 font-medium">No se encontraron miembros</p>
                        </div>
                    )}
                </div>
            </div>
        ) : selectedData && (
            /* === CHARGES DETAIL VIEW === */
            <div className="p-5 space-y-4">
                {/* Family group */}
                {selectedData.familyMembers.length > 1 && (
                    <div className="bg-blue-50 border border-blue-100 rounded-xl px-5 py-4">
                        <p className="text-xs font-black text-blue-400 uppercase tracking-widest mb-2.5">Grupo Familiar</p>
                        <div className="flex flex-wrap gap-2">
                            {selectedData.familyMembers.map(m => (
                                <div key={m.id} className="flex items-center gap-2 bg-white rounded-lg px-3 py-1.5 border border-blue-100">
                                    <div className="w-6 h-6 rounded bg-blue-100 flex items-center justify-center text-[9px] font-black text-blue-600">
                                        {getMemberInitials(m)}
                                    </div>
                                    <span className="text-sm font-bold text-blue-800">{getMemberShortName(m)}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Allocation tracker */}
                {Object.keys(allocations).length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl px-5 py-3">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Distribución del Capital</span>
                            <span className="text-[10px] font-bold text-slate-400">
                                {Object.keys(allocations).length} cargo{Object.keys(allocations).length > 1 ? 's' : ''}
                            </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mb-2">
                            <div
                                className={`h-full rounded-full transition-all duration-300 ${totalAllocated > paymentBudget ? 'bg-rose-400' : 'bg-emerald-500'}`}
                                style={{ width: `${paymentBudget > 0 ? Math.min(100, (totalAllocated / paymentBudget) * 100) : 0}%` }}
                            />
                        </div>
                        <div className="flex justify-between text-xs">
                            <div>
                                <span className="text-slate-400 font-medium">Asignado: </span>
                                <span className="text-slate-700 font-black">${totalAllocated.toFixed(2)}</span>
                            </div>
                            <div>
                                <span className="text-slate-400 font-medium">Restante: </span>
                                <span className={`font-black ${remaining > 0 ? 'text-emerald-600' : remaining === 0 ? 'text-slate-500' : 'text-rose-500'}`}>
                                    ${remaining.toFixed(2)}
                                </span>
                            </div>
                        </div>
                    </div>
                )}

                {/* Collapsible month sections */}
                {selectedData.periodGroups.map(({ period, charges, total }) => {
                    const isExpanded = expandedPeriods.has(period);
                    const isCurrent = period === currentPeriod;
                    const isPast = period < currentPeriod;
                    const periodAllocated = charges.reduce((sum, c) => sum + (allocations[c.fee.id]?.amount || 0), 0);
                    const regularizationMinimum = charges.reduce((sum, c) =>
                        sum + Number((c.fee as any).regularizationMinimum || 0), 0);

                    return (
                        <div key={period} className="border border-slate-200 rounded-xl overflow-hidden">
                            <button
                                onClick={() => togglePeriod(period)}
                                className={`w-full min-h-12 px-3 sm:px-5 py-3 sm:py-3.5 flex items-center justify-between gap-2 transition-colors ${isExpanded ? 'bg-slate-50' : 'bg-white hover:bg-slate-50'}`}
                            >
                                <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-left">
                                    <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-200 ${isExpanded ? '' : '-rotate-90'}`} />
                                    <Calendar className="hidden w-4 h-4 text-slate-400 sm:block" />
                                    <span className="whitespace-nowrap text-base font-bold text-slate-700">{formatPeriodLabel(period)}</span>
                                    {isCurrent && <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-black">ACTUAL</span>}
                                    {isPast && <span className="text-[10px] bg-rose-100 text-rose-600 px-2 py-0.5 rounded-full font-black">VENCIDO</span>}
                                    {regularizationMinimum > 0 && (
                                        <span className="text-[10px] bg-violet-100 text-violet-700 px-2 py-0.5 rounded-full font-black">
                                            MÍNIMO ${regularizationMinimum.toFixed(2)}
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2">
                                    {periodAllocated > 0 && (
                                        <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">-${periodAllocated.toFixed(2)}</span>
                                    )}
                                    <span className="text-base font-black text-slate-700">${total.toFixed(2)}</span>
                                </div>
                            </button>

                            {isExpanded && (
                                <div className="border-t border-slate-100 divide-y divide-slate-50">
                                    {charges.map((charge) => {
                                        const isSelected = !!allocations[charge.fee.id];
                                        const isEditing = editingFeeId === charge.fee.id;
                                        const allocAmount = allocations[charge.fee.id]?.amount || 0;
                                        const canSelect = isSelected || remaining > 0;
                                        const isSuspendedRegularization = charge.fee.id.startsWith('sum-suspended-capital|');

                                        return (
                                            <div
                                                key={charge.fee.id}
                                                className={`px-3 sm:px-5 py-2 sm:py-3 flex items-center gap-2 sm:gap-3 transition-all ${isSelected ? 'bg-emerald-50/60 cursor-pointer' : !canSelect ? 'opacity-40 cursor-not-allowed' : 'hover:bg-slate-50/80 cursor-pointer'}`}
                                            >
                                                <button
                                                    onClick={() => { if (!canSelect) return; toggleAllocation(charge.fee.id, charge.totalWithFine); }}
                                                    disabled={!canSelect}
                                                    role="checkbox"
                                                    aria-checked={isSelected}
                                                    aria-label={`Seleccionar ${isSuspendedRegularization ? 'Regularización de capital' : getTypeLabel(charge.fee.type)}`}
                                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl disabled:cursor-not-allowed"
                                                >
                                                    <span className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${isSelected
                                                        ? 'bg-emerald-500 border-emerald-500'
                                                        : !canSelect ? 'border-slate-200 bg-slate-100' : 'border-slate-300 hover:border-emerald-300'
                                                        }`}>
                                                        {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                                                    </span>
                                                </button>

                                                <div className="flex-1 min-w-0" onClick={() => { if (!canSelect) return; toggleAllocation(charge.fee.id, charge.totalWithFine); }}>
                                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                                        <span className="text-sm font-bold text-slate-700">{isSuspendedRegularization ? 'Regularización de capital' : getTypeLabel(charge.fee.type)}</span>
                                                        {selectedData.familyMembers.length > 1 && (
                                                            <span className="max-w-full text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-bold truncate">
                                                                {getMemberShortName(charge.member)}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {isSuspendedRegularization && (
                                                        <p className="text-xs font-bold text-violet-600 mt-0.5">
                                                            Depósito mínimo del mes: ${Number((charge.fee as any).regularizationMinimum || 0).toFixed(2)}
                                                        </p>
                                                    )}
                                                    {charge.fine > 0 && (
                                                        <p className="text-xs font-bold text-rose-500 mt-0.5">+${charge.fine.toFixed(2)} multa</p>
                                                    )}
                                                </div>

                                                <div className="text-right flex-shrink-0 flex items-center gap-2">
                                                    {isSelected && !isEditing ? (
                                                        <>
                                                            <div>
                                                                <p className={`text-sm font-black ${allocAmount < charge.totalWithFine ? 'text-amber-600' : 'text-emerald-600'}`}>
                                                                    ${allocAmount.toFixed(2)}
                                                                </p>
                                                                {allocAmount < charge.totalWithFine && (
                                                                    <p className="text-[10px] text-slate-400 font-medium line-through">${charge.totalWithFine.toFixed(2)}</p>
                                                                )}
                                                            </div>
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); startEdit(charge.fee.id); }}
                                                                aria-label="Editar monto"
                                                                className="flex h-11 w-11 items-center justify-center hover:bg-emerald-100 rounded-lg transition-colors"
                                                                title="Editar monto"
                                                            >
                                                                <Pencil className="w-3.5 h-3.5 text-emerald-600" />
                                                            </button>
                                                        </>
                                                    ) : isEditing ? (
                                                        <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                                            <span className="text-sm font-bold text-slate-400">$</span>
                                                            <input
                                                                type="number"
                                                                value={editAmount}
                                                                onChange={e => setEditAmount(e.target.value)}
                                                                onKeyDown={e => { if (e.key === 'Enter') confirmEdit(charge.fee.id); if (e.key === 'Escape') setEditingFeeId(null); }}
                                                                inputMode="decimal"
                                                                className="w-24 px-2 py-2 text-base sm:text-sm font-bold text-right border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                                                                autoFocus
                                                                min="0"
                                                                max={charge.totalWithFine}
                                                                step="0.01"
                                                            />
                                                            <button
                                                                onClick={() => confirmEdit(charge.fee.id)}
                                                                aria-label="Confirmar monto"
                                                                className="flex h-11 w-11 items-center justify-center bg-emerald-500 hover:bg-emerald-600 rounded-lg transition-colors"
                                                            >
                                                                <Check className="w-3.5 h-3.5 text-white" />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div>
                                                            <p className="text-sm font-black text-slate-800">${charge.pending.toFixed(2)}</p>
                                                            {charge.fine > 0 && (
                                                                <p className="text-[10px] text-rose-500 font-bold">+${charge.fine.toFixed(2)}</p>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    );
                })}

                {/* No charges */}
                {selectedData.periodGroups.length === 0 && (
                    <div className="py-16 text-center">
                        <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
                        <p className="text-base font-bold text-slate-600">Sin deudas pendientes</p>
                        <p className="text-sm text-slate-400 font-medium mt-1">Este miembro está al día</p>
                    </div>
                )}

                {/* Grand total */}
                {selectedData.periodGroups.length > 0 && (() => {
                    const grandTotal = selectedData.periodGroups.reduce((sum, pg) => sum + pg.total, 0);
                    return (
                        <div className="bg-slate-800 rounded-xl px-6 py-4 flex items-center justify-between">
                            <p className="text-sm text-slate-400 font-bold uppercase tracking-widest">Deuda Total</p>
                            <p className="text-2xl font-black text-white">${grandTotal.toFixed(2)}</p>
                        </div>
                    );
                })()}
            </div>
        )}
    </div>
  );
}
