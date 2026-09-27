"use client";

import React, { useEffect, useMemo, useState } from 'react';
import {
    UserMinus, Search, ChevronRight, Wallet, Gift, Briefcase,
    Landmark, Percent, AlertTriangle, PiggyBank, ArrowLeftRight, History, Undo2, CheckCircle2, X, MessageCircle
} from 'lucide-react';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { calculateFine, checkOverdue } from '@/utils/financialUtils';
import { formatMemberName } from '@/lib/memberName';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';

// Mismo redondeo a centavos que ChargesService.roundCents en backend -- evita que la
// simulación en vivo del modal diverja del backend por arrastre de flotantes.
const roundCents = (n: number) => Math.round(n * 100) / 100;
import { Member, Fee } from '@/app/admin/groups/[slug]/types';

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
    handleUndoMemberAction: (memberId: string, actionId: string) => Promise<{ success: boolean }>;
    handleSendClosureReport: (memberId: string) => Promise<{ success: boolean }>;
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

const displayName = (m: Member) => formatMemberName(m).toLowerCase();

// Mismo patrón plano que MemberPaymentPanel.tsx getFamilyInfo/getFamilyMembers:
// jefe + dependientes directos, sin resolver cadenas de más de un nivel (no
// existen hoy en ningún otro lugar de la app). Devuelve [member] solo si no
// tiene relación familiar.
function getFamilyMembers(memberId: string, allMembers: Member[]): Member[] {
    const member = allMembers.find(m => m.id === memberId);
    if (!member) return [];
    const isHead = allMembers.some(m => m.family_head_id === member.id);
    const dependents = allMembers.filter(m => m.family_head_id === member.id);
    const head = member.family_head_id ? allMembers.find(m => m.id === member.family_head_id) : null;
    if (isHead) return [member, ...dependents];
    if (head) {
        const allDependents = allMembers.filter(m => m.family_head_id === head.id);
        return [head, ...allDependents];
    }
    return [member];
}

// Extraído de useMemberSuspensionSummary para poder computar el mismo desglose
// por cada miembro de una familia y sumarlos (useFamilySuspensionSummary).
function computeMemberSuspension(member: Member, fees: Fee[], loans: any[], groupConfig: any, currentTime: Date) {
    const memberFees = fees.filter(f => f.user_id === member.id);
    const memberLoans = loans.filter((l: any) => l.user_id === member.id);

    const result = {
            fee: { pending: 0, pendingCount: 0, favor: 0 },
            agasajo: { pending: 0, pendingCount: 0, favor: 0 },
            adminFee: { pending: 0, pendingCount: 0 },
            loanCapital: { pending: 0, pendingCount: 0 },
            loanInterest: { pending: 0, pendingCount: 0 },
            fines: { pending: 0, pendingCount: 0 },
            finesPaid: 0,
        };
        const loanInterestByLoan: Record<string, number> = {};

        for (const f of memberFees) {
            const amount = Number(f.amount);
            const paidAmount = Number(f.paid_amount || (f.status === 'paid' ? f.amount : 0));
            // El monto original ahorrado NO debe incluir la multa que ya se cobró
            // dentro de ese mismo pago -- se muestran separados para no mezclar
            // "ahorro puro" con "penalización ya pagada". Tampoco debe incluir lo que
            // ya se liquidó contra deuda vía internal_transfers (ver settleMemberSavings
            // en charges.service.ts) -- de lo contrario el ahorro "a favor" se muestra
            // como si no se hubiera consumido, aunque el backend ya no lo deje reusar.
            const fineAlreadyPaid = Number(f.fine_amount || 0);
            const alreadyTransferredOut = Number(f.transferred_out || 0);
            const baseFavor = paidAmount - fineAlreadyPaid - alreadyTransferredOut;

            // A favor: lo ya efectivamente pagado (el ahorro/agasajo acumulado del socio)
            if (f.type === 'fee' && baseFavor > 0) result.fee.favor += baseFavor;
            if (f.type === 'agasajo' && baseFavor > 0) result.agasajo.favor += baseFavor;
            if (fineAlreadyPaid > 0) result.finesPaid += fineAlreadyPaid;
            // Una cuota type='fine' (multa ya congelada, ver deletePendingFeesForMember) ES
            // la multa entera -- no tiene una "base" separada, así que su fine_amount
            // siempre queda en 0 al pagarse (esa columna es para la multa que se agrega
            // ENCIMA de otro cargo). Sin este caso, una multa congelada pagada desaparecía
            // de "Multas ya pagadas" sin dejar rastro, aunque el dinero sí se cobró.
            if (f.type === 'fine' && f.status === 'paid') result.finesPaid += paidAmount;

            if (f.status === 'paid') continue;

            // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
            // finalizeSource en charges.service.ts) -- restar fineAlreadyPaid evita
            // confundir "multa preservada" con "base ya pagada" y subestimar la deuda.
            const remainingBase = amount - (paidAmount - fineAlreadyPaid);
            const isOverdue = new Date(f.due_date) < currentTime;

            // Multa congelada (ver ChargesService.deletePendingFeesForMember): ya es el
            // monto final de la penalización, no un cargo que siga generando multa propia.
            if (f.type === 'fine') {
                result.fines.pending += remainingBase;
                result.fines.pendingCount += 1;
                continue;
            }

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

            // Préstamos nuevos (Fase 2 "Valores Independientes"): capital e interés ya son
            // cargos propios, no hay nada que partir. El capital NUNCA genera multa (mismo
            // criterio que financialUtils.ts checkOverdue).
            if (f.type === 'loan_capital') {
                result.loanCapital.pending += remainingBase;
                if (remainingBase > 0) result.loanCapital.pendingCount += 1;
                continue;
            }

            if (f.type === 'loan_interest') {
                result.loanInterest.pending += remainingBase;
                if (remainingBase > 0) result.loanInterest.pendingCount += 1;

                const loanId = f.loan_id || f.notes?.match(/Préstamo\s+([a-f0-9-]+)/i)?.[1];
                const associatedLoan = loanId
                    ? memberLoans.find((l: any) => l.id === loanId)
                    : memberLoans.find((l: any) => l.status === 'active' || l.status === 'approved');
                if (associatedLoan && remainingBase > 0) {
                    loanInterestByLoan[associatedLoan.id] = (loanInterestByLoan[associatedLoan.id] || 0) + remainingBase;
                }

                if (!f.interest_waived && isOverdue) {
                    const fine = calculateFine(remainingBase, new Date(f.due_date), f.type, groupConfig, currentTime);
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
            .map((l: any) => ({ ...l, pendingInterest: loanInterestByLoan[l.id], ownerName: displayName(member), ownerId: member.id }));

    return { ...result, totalPending, totalFavor, net: totalFavor - totalPending, loansWithPendingInterest };
}

function useMemberSuspensionSummary(member: Member | null, fees: Fee[], loans: any[], groupConfig: any, currentTime: Date) {
    return useMemo(() => {
        if (!member) return null;
        return computeMemberSuspension(member, fees, loans, groupConfig, currentTime);
    }, [member, fees, loans, groupConfig, currentTime]);
}

// Suma el desglose de computeMemberSuspension a través de todos los miembros de
// una familia -- mismos campos que el resumen individual, más un desglose por
// socio (memberBreakdown) para mostrar transparencia en la vista conjunta.
function useFamilySuspensionSummary(familyMembers: Member[], fees: Fee[], loans: any[], groupConfig: any, currentTime: Date) {
    return useMemo(() => {
        if (familyMembers.length === 0) return null;

        const perMember = familyMembers.map(m => ({ member: m, summary: computeMemberSuspension(m, fees, loans, groupConfig, currentTime) }));

        const sum = (key: 'pending' | 'favor', bucket: 'fee' | 'agasajo' | 'adminFee' | 'loanCapital' | 'loanInterest' | 'fines') =>
            perMember.reduce((acc, p) => acc + ((p.summary as any)[bucket]?.[key] || 0), 0);
        const sumCount = (bucket: 'fee' | 'agasajo' | 'adminFee' | 'loanCapital' | 'loanInterest' | 'fines') =>
            perMember.reduce((acc, p) => acc + ((p.summary as any)[bucket]?.pendingCount || 0), 0);

        const result = {
            fee: { pending: sum('pending', 'fee'), pendingCount: sumCount('fee'), favor: sum('favor', 'fee') },
            agasajo: { pending: sum('pending', 'agasajo'), pendingCount: sumCount('agasajo'), favor: sum('favor', 'agasajo') },
            adminFee: { pending: sum('pending', 'adminFee'), pendingCount: sumCount('adminFee') },
            loanCapital: { pending: sum('pending', 'loanCapital'), pendingCount: sumCount('loanCapital') },
            loanInterest: { pending: sum('pending', 'loanInterest'), pendingCount: sumCount('loanInterest') },
            fines: { pending: sum('pending', 'fines'), pendingCount: sumCount('fines') },
            finesPaid: perMember.reduce((acc, p) => acc + p.summary.finesPaid, 0),
        };
        const totalPending = perMember.reduce((acc, p) => acc + p.summary.totalPending, 0);
        const totalFavor = perMember.reduce((acc, p) => acc + p.summary.totalFavor, 0);
        const loansWithPendingInterest = perMember.flatMap(p => p.summary.loansWithPendingInterest);
        const memberBreakdown = perMember.map(p => ({ member: p.member, net: p.summary.net }));

        return { ...result, totalPending, totalFavor, net: totalFavor - totalPending, loansWithPendingInterest, memberBreakdown };
    }, [familyMembers, fees, loans, groupConfig, currentTime]);
}

interface ItemModalCharge {
    id: string; period: string; due_date: string; amount: number; paid_amount: number; status: string; ownerId: string; ownerName: string; fine: number;
}

// Cuotas individuales fee/agasajo/adminFee de una persona o familia, separadas
// pagadas vs pendientes, para el modal de detalle por ítem donde el admin elige
// puntualmente cuáles "Omitir" en vez de un botón de "eliminar todas". La multa se
// calcula en vivo solo para mostrarla -- si tiene multa y se omite, el backend la
// congela en un cargo type='fine' aparte (ver ChargesService.deletePendingFeesForMember).
function buildItemModalCharges(type: 'fee' | 'agasajo' | 'adminFee', people: Member[], fees: Fee[], groupConfig: any, currentTime: Date): { paid: ItemModalCharge[]; pending: ItemModalCharge[] } {
    const nameById = new Map(people.map(m => [m.id, displayName(m)]));
    const ids = new Set(people.map(m => m.id));
    const paid: ItemModalCharge[] = [];
    const pending: ItemModalCharge[] = [];
    for (const f of fees) {
        if (f.type !== type || !ids.has(f.user_id)) continue;
        // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
        // finalizeSource en charges.service.ts) -- restar fine_amount da la base
        // REALMENTE paga, para no confundirla con multa preservada.
        const trueBasePaid = Number(f.paid_amount || 0) - Number(f.fine_amount || 0);
        // checkOverdue (no una comparación de fecha a mano) excluye adminFee/fine --
        // Administrativo nunca genera multa, mismo criterio que computeMemberSuspension.
        const fine = checkOverdue(f, currentTime)
            ? calculateFine(Number(f.amount) - trueBasePaid, new Date(f.due_date), f.type, groupConfig, currentTime)
            : 0;
        const row: ItemModalCharge = {
            id: f.id, period: f.period, due_date: f.due_date, amount: Number(f.amount),
            paid_amount: trueBasePaid, status: f.status,
            ownerId: f.user_id, ownerName: nameById.get(f.user_id) || '', fine,
        };
        if (f.status === 'paid') paid.push(row);
        else if (f.status === 'pending' || f.status === 'partial') pending.push(row);
    }
    paid.sort((a, b) => a.period.localeCompare(b.period));
    pending.sort((a, b) => a.period.localeCompare(b.period));
    return { paid, pending };
}

interface LoanInterestRow {
    chargeId: string; loanId: string; period: string; capitalPortion: number; interestPortion: number; ownerId: string; ownerName: string;
}

// Igual desglose capital/interés por cuota que computeMemberSuspension, pero a
// nivel de cada cargo individual (no sumado) -- necesario para que el modal
// permita condonar el interés de una cuota puntual sin tocar las demás.
function buildLoanInterestRows(people: Member[], fees: Fee[], loans: any[], currentTime: Date): LoanInterestRow[] {
    const rows: LoanInterestRow[] = [];
    for (const member of people) {
        const memberLoans = loans.filter((l: any) => l.user_id === member.id);

        // Préstamos viejos: capital+interés combinados en un solo cargo, hay que partir.
        const legacyFees = fees.filter(f => f.user_id === member.id && f.type === 'loan_payment' && f.status !== 'paid' && !f.interest_waived);
        for (const f of legacyFees) {
            const loanIdMatch = f.loan_id || f.notes?.match(/Préstamo\s+([a-f0-9-]+)/i)?.[1];
            const associatedLoan = loanIdMatch
                ? memberLoans.find((l: any) => l.id === loanIdMatch)
                : memberLoans.find((l: any) => l.status === 'active' || l.status === 'approved');
            if (!associatedLoan || !['active', 'approved'].includes(associatedLoan.status) || !(Number(associatedLoan.term_months) > 0)) continue;

            const remainingBase = Number(f.amount) - Number(f.paid_amount || 0);
            const capitalPerMonth = Number(associatedLoan.amount) / Number(associatedLoan.term_months);
            const interestPerMonth = Number(associatedLoan.amount) * (Number(associatedLoan.interest_rate) / 100);
            const totalPerMonth = capitalPerMonth + interestPerMonth;
            if (totalPerMonth <= 0) continue;

            const interestPortion = remainingBase * (interestPerMonth / totalPerMonth);
            if (interestPortion <= 0) continue;
            rows.push({
                chargeId: f.id, loanId: associatedLoan.id, period: f.period,
                capitalPortion: remainingBase * (capitalPerMonth / totalPerMonth),
                interestPortion, ownerId: member.id, ownerName: displayName(member),
            });
        }

        // Préstamos nuevos (Fase 2): loan_interest ya es 100% interés, cargo propio --
        // no hay nada que partir. capitalPortion es solo informativo (se muestra en la
        // fila), buscando el cargo loan_capital hermano del mismo préstamo/período.
        const newInterestFees = fees.filter(f => f.user_id === member.id && f.type === 'loan_interest' && f.status !== 'paid' && !f.interest_waived);
        for (const f of newInterestFees) {
            const loanId = f.loan_id || f.notes?.match(/Préstamo\s+([a-f0-9-]+)/i)?.[1];
            const associatedLoan = loanId
                ? memberLoans.find((l: any) => l.id === loanId)
                : memberLoans.find((l: any) => l.status === 'active' || l.status === 'approved');
            if (!associatedLoan || !['active', 'approved'].includes(associatedLoan.status)) continue;

            const interestPortion = Number(f.amount) - Number(f.paid_amount || 0);
            if (interestPortion <= 0) continue;

            const siblingCapital = fees.find(c => c.user_id === member.id && c.type === 'loan_capital' && (c.loan_id || c.notes?.match(/Préstamo\s+([a-f0-9-]+)/i)?.[1]) === associatedLoan.id && c.period === f.period);
            const capitalPortion = siblingCapital ? Number(siblingCapital.amount) - Number(siblingCapital.paid_amount || 0) : 0;

            rows.push({
                chargeId: f.id, loanId: associatedLoan.id, period: f.period,
                capitalPortion, interestPortion, ownerId: member.id, ownerName: displayName(member),
            });
        }
    }
    rows.sort((a, b) => a.period.localeCompare(b.period));
    return rows;
}

const ITEM_MODAL_LABELS: Record<'fee' | 'agasajo' | 'adminFee', string> = {
    fee: 'Aportes', agasajo: 'Agasajo', adminFee: 'Administrativo',
};

function ItemDetailModal({
    type, people, fees, groupConfig, currentTime, isFamilyMode, onClose, onOmit, busy,
}: {
    type: 'fee' | 'agasajo' | 'adminFee';
    people: Member[];
    fees: Fee[];
    groupConfig: any;
    currentTime: Date;
    isFamilyMode: boolean;
    onClose: () => void;
    onOmit: (selections: { memberId: string; chargeIds: string[] }[]) => Promise<void>;
    busy: boolean;
}) {
    const { paid, pending } = useMemo(() => buildItemModalCharges(type, people, fees, groupConfig, currentTime), [type, people, fees, groupConfig, currentTime]);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const toggle = (id: string) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const handleConfirm = async () => {
        const byMember = new Map<string, string[]>();
        for (const row of pending) {
            if (!selected.has(row.id)) continue;
            const arr = byMember.get(row.ownerId) || [];
            arr.push(row.id);
            byMember.set(row.ownerId, arr);
        }
        const selections = Array.from(byMember.entries()).map(([memberId, chargeIds]) => ({ memberId, chargeIds }));
        if (selections.length === 0) return;
        await onOmit(selections);
        setSelected(new Set());
    };

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                    <h3 className="text-lg font-black text-slate-800">{ITEM_MODAL_LABELS[type]} {isFamilyMode ? '(vinculado)' : ''}</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-5 space-y-6">
                    <div>
                        <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Pendientes — elige cuáles omitir</h4>
                        {pending.some(row => row.fine > 0) && (
                            <p className="text-[11px] font-semibold text-amber-600 mb-2">
                                Las que tienen multa acumulada se marcan aparte -- al omitirlas, esa multa NO desaparece: queda como un cargo de "Multa" pendiente por separado.
                            </p>
                        )}
                        {pending.length === 0 ? (
                            <p className="text-sm text-slate-400">Sin cuotas pendientes.</p>
                        ) : (
                            <div className="space-y-1.5">
                                {pending.map(row => (
                                    <label key={row.id} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                                        <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggle(row.id)} className="w-4 h-4 accent-rose-600" />
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-bold text-slate-700">{row.period} {row.status === 'partial' ? '(parcial)' : ''}</p>
                                            {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{row.ownerName}</p>}
                                            {row.fine > 0 && <p className="text-[11px] font-semibold text-amber-600 mt-0.5">+ {fmt(row.fine)} de multa se conservará aparte</p>}
                                        </div>
                                        <span className="text-sm font-black text-slate-700">{fmt(row.amount - row.paid_amount)}</span>
                                    </label>
                                ))}
                            </div>
                        )}
                    </div>
                    <div>
                        <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Ya pagadas</h4>
                        {paid.length === 0 ? (
                            <p className="text-sm text-slate-400">Sin cuotas pagadas.</p>
                        ) : (
                            <div className="space-y-1.5">
                                {paid.map(row => (
                                    <div key={row.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-100">
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-bold text-slate-700">{row.period}</p>
                                            {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{row.ownerName}</p>}
                                        </div>
                                        <span className="text-sm font-black text-emerald-700">{fmt(row.amount)}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
                <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0">
                    <p className="text-xs font-semibold text-slate-400">{selected.size} seleccionada{selected.size !== 1 ? 's' : ''}</p>
                    <div className="flex items-center gap-2">
                        <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 transition-all">Cerrar</button>
                        <button
                            onClick={handleConfirm}
                            disabled={selected.size === 0 || busy}
                            className="px-4 py-2.5 rounded-xl text-sm font-black bg-rose-600 hover:bg-rose-700 text-white transition-all disabled:opacity-50"
                        >
                            Omitir seleccionadas
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function LoanInterestModal({
    people, fees, loans, currentTime, isFamilyMode, onClose, onOmit, busy, onConsolidateCapital, consolidatingLoanId,
}: {
    people: Member[]; fees: Fee[]; loans: any[]; currentTime: Date; isFamilyMode: boolean;
    onClose: () => void; onOmit: (selections: { loanId: string; chargeIds: string[] }[]) => Promise<void>; busy: boolean;
    onConsolidateCapital: (loanId: string) => Promise<void>; consolidatingLoanId: string | null;
}) {
    const rows = useMemo(() => buildLoanInterestRows(people, fees, loans, currentTime), [people, fees, loans, currentTime]);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    // Un botón de consolidar por préstamo (no por cuota): junta todo el capital
    // futuro pendiente de ese préstamo en una sola cuota tipo agasajo. Se calcula
    // sobre los mismos rows ya armados por buildLoanInterestRows, agrupando por
    // loanId.
    const loanCapitalTotals = useMemo(() => {
        const byLoan = new Map<string, { loanId: string; ownerName: string; totalCapital: number; quotas: number }>();
        for (const row of rows) {
            const entry = byLoan.get(row.loanId) || { loanId: row.loanId, ownerName: row.ownerName, totalCapital: 0, quotas: 0 };
            entry.totalCapital += row.capitalPortion;
            entry.quotas += 1;
            byLoan.set(row.loanId, entry);
        }
        return Array.from(byLoan.values()).filter(e => e.totalCapital > 0 && e.quotas > 1);
    }, [rows]);

    const toggle = (id: string) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const handleConfirm = async () => {
        const byLoan = new Map<string, string[]>();
        for (const row of rows) {
            if (!selected.has(row.chargeId)) continue;
            const arr = byLoan.get(row.loanId) || [];
            arr.push(row.chargeId);
            byLoan.set(row.loanId, arr);
        }
        const selections = Array.from(byLoan.entries()).map(([loanId, chargeIds]) => ({ loanId, chargeIds }));
        if (selections.length === 0) return;
        await onOmit(selections);
        setSelected(new Set());
    };

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                    <h3 className="text-lg font-black text-slate-800">Interés de Préstamos {isFamilyMode ? '(vinculado)' : ''}</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-5">
                    {loanCapitalTotals.length > 0 && (
                        <div className="mb-4 space-y-1.5">
                            <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Consolidar capital restante en una sola cuota (sin multa, arrastra como el agasajo)</h4>
                            {loanCapitalTotals.map(entry => (
                                <div key={entry.loanId} className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-indigo-100 bg-indigo-50/40">
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-slate-700">Préstamo #{entry.loanId.split('-')[0]} · {entry.quotas} cuotas de capital</p>
                                        {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{entry.ownerName}</p>}
                                        <p className="text-[11px] font-semibold text-slate-400 mt-0.5">Capital pendiente: {fmt(entry.totalCapital)}</p>
                                    </div>
                                    <button
                                        onClick={() => onConsolidateCapital(entry.loanId)}
                                        disabled={consolidatingLoanId === entry.loanId || busy}
                                        className="shrink-0 px-3.5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white transition-all disabled:opacity-50"
                                    >
                                        {consolidatingLoanId === entry.loanId ? 'Consolidando...' : 'Consolidar capital'}
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Elige qué cuotas de interés omitir — el capital se mantiene exigible</h4>
                    {rows.length === 0 ? (
                        <p className="text-sm text-slate-400">Sin cuotas con interés pendiente.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {rows.map(row => (
                                <label key={row.chargeId} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                                    <input type="checkbox" checked={selected.has(row.chargeId)} onChange={() => toggle(row.chargeId)} className="w-4 h-4 accent-amber-600" />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-bold text-slate-700">{row.period} · Préstamo #{row.loanId.split('-')[0]}</p>
                                        {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{row.ownerName}</p>}
                                        <p className="text-[11px] font-semibold text-slate-400 mt-0.5">Capital {fmt(row.capitalPortion)} · Interés {fmt(row.interestPortion)}</p>
                                    </div>
                                </label>
                            ))}
                        </div>
                    )}
                </div>
                <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0">
                    <p className="text-xs font-semibold text-slate-400">{selected.size} seleccionada{selected.size !== 1 ? 's' : ''}</p>
                    <div className="flex items-center gap-2">
                        <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 transition-all">Cerrar</button>
                        <button
                            onClick={handleConfirm}
                            disabled={selected.size === 0 || busy}
                            className="px-4 py-2.5 rounded-xl text-sm font-black bg-amber-500 hover:bg-amber-600 text-white transition-all disabled:opacity-50"
                        >
                            Omitir interés seleccionado
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

interface PayableRow {
    id: string; type: 'fee' | 'agasajo' | 'adminFee' | 'loan_payment' | 'loan_capital' | 'loan_interest' | 'fine';
    period: string; displayLabel: string; due_date: string; owed: number; base: number; fine: number;
    ownerId: string; ownerName: string;
}

const PAYABLE_TYPE_LABELS: Record<PayableRow['type'], string> = {
    fee: 'Aporte', agasajo: 'Agasajo', adminFee: 'Administrativo', loan_payment: 'Préstamo',
    loan_capital: 'Capital Préstamo', loan_interest: 'Interés Préstamo', fine: 'Multa',
};

// Mismas etiquetas que ya usan las tarjetas de "Valores Pendientes" (Aportes,
// Agasajo, Administrativo, ...) -- encabezados de sección, no pluralización genérica.
const PAYABLE_SECTION_LABELS: Record<PayableRow['type'], string> = {
    fee: 'Aportes', agasajo: 'Agasajo', adminFee: 'Administrativo', loan_payment: 'Préstamos',
    loan_capital: 'Capital Préstamos', loan_interest: 'Interés Préstamos', fine: 'Multas',
};

// Orden de secciones del modal (mismo criterio visual que las tarjetas de
// "Valores Pendientes"): agrupar por tipo en vez de una lista plana intercalada
// por fecha de vencimiento, que resultaba difícil de escanear con familias.
const PAYABLE_TYPE_ORDER: PayableRow['type'][] = ['fee', 'agasajo', 'adminFee', 'loan_payment', 'loan_capital', 'loan_interest', 'fine'];

// Mismo cálculo de deuda + multa por cargo que ChargesService.settleMemberSavings
// (fineBase = interés teórico mensual del préstamo para loan_payment, si no, el
// propio saldo pendiente) -- para que lo que ve el admin en el modal coincida
// exactamente con lo que el backend va a cobrar al confirmar.
function buildPayableCharges(people: Member[], fees: Fee[], loans: any[], groupConfig: any, currentTime: Date): PayableRow[] {
    const nameById = new Map(people.map(m => [m.id, displayName(m)]));
    const ids = new Set(people.map(m => m.id));
    const rows: PayableRow[] = [];
    for (const f of fees) {
        if (!ids.has(f.user_id)) continue;
        if (f.status !== 'pending' && f.status !== 'partial') continue;
        if (!['fee', 'agasajo', 'adminFee', 'loan_payment', 'loan_capital', 'loan_interest', 'fine'].includes(f.type)) continue;
        // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
        // finalizeSource en charges.service.ts) -- restar fine_amount evita mostrar/cobrar
        // de menos en un cargo tocado por una liquidación.
        const base = Number(f.amount) - (Number(f.paid_amount || 0) - Number(f.fine_amount || 0));
        let fine = 0;
        if (!f.interest_waived && checkOverdue(f, currentTime)) {
            let fineBase = base;
            if (f.type === 'loan_payment') {
                const memberLoans = loans.filter((l: any) => l.user_id === f.user_id);
                const loanIdMatch = f.notes?.match(/Préstamo\s+([a-f0-9-]+)/i)?.[1];
                const associatedLoan = loanIdMatch
                    ? memberLoans.find((l: any) => l.id === loanIdMatch)
                    : memberLoans.find((l: any) => l.status === 'active' || l.status === 'approved');
                if (associatedLoan && Number(associatedLoan.amount) > 0) {
                    fineBase = Number(associatedLoan.amount) * (Number(associatedLoan.interest_rate) / 100);
                }
            }
            fine = calculateFine(fineBase, new Date(f.due_date), f.type, groupConfig, currentTime);
        }
        // Una multa congelada (ver ChargesService.deletePendingFeesForMember) tiene un
        // period sintético "AAAA-MM-multa-<tipo>" para no chocar con la restricción
        // UNIQUE -- mostrarlo tal cual confunde, así que se reconstruye una etiqueta
        // legible: "AAAA-MM · multa de <tipo original>".
        let displayLabel = f.period;
        if (f.type === 'fine') {
            const match = f.period.match(/^(.*)-multa-(\w+)$/);
            if (match) {
                const [, origPeriod, origType] = match;
                const origLabel = PAYABLE_TYPE_LABELS[origType as PayableRow['type']] || origType;
                displayLabel = `${origPeriod} · multa de ${origLabel}`;
            }
        }
        rows.push({
            id: f.id, type: f.type as PayableRow['type'], period: f.period, displayLabel, due_date: f.due_date,
            owed: base + fine, base, fine, ownerId: f.user_id, ownerName: nameById.get(f.user_id) || '',
        });
    }
    rows.sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
    return rows;
}

function PaySavingsModal({
    people, fees, loans, groupConfig, currentTime, availableFavor, isFamilyMode, onClose, onPay, busy,
}: {
    people: Member[]; fees: Fee[]; loans: any[]; groupConfig: any; currentTime: Date; availableFavor: number;
    isFamilyMode: boolean; onClose: () => void; onPay: (chargeIds: string[]) => Promise<void>; busy: boolean;
}) {
    const rows = useMemo(() => buildPayableCharges(people, fees, loans, groupConfig, currentTime), [people, fees, loans, groupConfig, currentTime]);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const toggle = (id: string) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const sections = useMemo(
        () => PAYABLE_TYPE_ORDER
            .map(type => ({ type, rows: rows.filter(r => r.type === type) }))
            .filter(s => s.rows.length > 0),
        [rows]
    );

    const toggleSection = (sectionRows: PayableRow[]) => {
        const allSelected = sectionRows.every(r => selected.has(r.id));
        setSelected(prev => {
            const next = new Set(prev);
            for (const r of sectionRows) {
                if (allSelected) next.delete(r.id); else next.add(r.id);
            }
            return next;
        });
    };

    const selectedTotal = rows.filter(r => selected.has(r.id)).reduce((acc, r) => acc + r.owed, 0);
    const exceedsAvailable = selectedTotal > availableFavor;

    const rowById = useMemo(() => new Map(rows.map(r => [r.id, r])), [rows]);

    // Simulación en vivo del reparto: el admin elige a mano qué pagar, así que el orden
    // de cobertura es el orden en que fue marcando cada casilla (selected, un Set, ya
    // preserva orden de inserción), no la fecha de vencimiento -- el backend
    // (settleMemberSavings) respeta ese mismo orden cuando recibe chargeIds explícitos.
    const { coverageById, remainingAvailable } = useMemo(() => {
        const map = new Map<string, { covered: number; remaining: number }>();
        let runningAvailable = availableFavor;
        for (const id of selected) {
            const r = rowById.get(id);
            if (!r) continue;
            const covered = roundCents(Math.min(r.owed, Math.max(runningAvailable, 0)));
            const remaining = roundCents(r.owed - covered);
            map.set(id, { covered, remaining });
            runningAvailable = roundCents(runningAvailable - covered);
        }
        return { coverageById: map, remainingAvailable: Math.max(runningAvailable, 0) };
    }, [rowById, selected, availableFavor]);

    const handleConfirm = async () => {
        const chargeIds = Array.from(selected);
        if (chargeIds.length === 0) return;
        await onPay(chargeIds);
        setSelected(new Set());
    };

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                    <h3 className="text-lg font-black text-slate-800">Pagar con ahorro {isFamilyMode ? '(vinculado)' : ''}</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                    <p className="text-[11px] font-semibold text-slate-400">
                        Se pagan en el orden en que las vayas marcando, hasta agotar el ahorro disponible -- lo que no alcance a cubrir queda pendiente o parcial.
                    </p>
                    {sections.length === 0 ? (
                        <p className="text-sm text-slate-400">Sin deudas pendientes.</p>
                    ) : sections.map(section => {
                        const allSelected = section.rows.every(r => selected.has(r.id));
                        return (
                            <div key={section.type}>
                                <div className="flex items-center justify-between mb-2">
                                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-400">
                                        {PAYABLE_SECTION_LABELS[section.type]}
                                    </h4>
                                    <button
                                        onClick={() => toggleSection(section.rows)}
                                        className="text-[11px] font-bold text-emerald-600 hover:text-emerald-700 transition-colors"
                                    >
                                        {allSelected ? 'Deseleccionar todos' : 'Seleccionar todos'}
                                    </button>
                                </div>
                                <div className="space-y-1.5">
                                    {section.rows.map(row => {
                                        const coverage = coverageById.get(row.id);
                                        const isPartial = coverage && coverage.remaining > 0.005;
                                        return (
                                        <label key={row.id} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                                            <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggle(row.id)} className="w-4 h-4 accent-emerald-600" />
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-bold text-slate-700">{row.displayLabel}</p>
                                                {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{row.ownerName}</p>}
                                                {row.fine > 0 && <p className="text-[11px] font-semibold text-amber-600 mt-0.5">Incluye {fmt(row.fine)} de multa</p>}
                                                {isPartial && (
                                                    <p className="text-[11px] font-black text-amber-600 mt-0.5">
                                                        Cubre {fmt(coverage!.covered)} · queda debiendo {fmt(coverage!.remaining)}
                                                    </p>
                                                )}
                                            </div>
                                            <span className={`text-sm font-black ${isPartial ? 'text-amber-600' : 'text-slate-700'}`}>{fmt(row.owed)}</span>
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
                            {selected.size > 0 && <span className="text-slate-300"> (de {fmt(availableFavor)})</span>}
                        </span>
                        <span className={exceedsAvailable ? 'text-amber-600' : 'text-slate-400'}>
                            Seleccionado: <span className="font-black">{fmt(selectedTotal)}</span>
                        </span>
                    </div>
                    {exceedsAvailable && (
                        <p className="text-[11px] font-semibold text-amber-600">
                            El ahorro no alcanza para todo lo seleccionado -- se pagará en orden hasta agotarse, dejando el resto pendiente o parcial.
                        </p>
                    )}
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-slate-400">{selected.size} cargo{selected.size !== 1 ? 's' : ''} seleccionado{selected.size !== 1 ? 's' : ''}</p>
                        <div className="flex items-center gap-2">
                            <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 transition-all">Cerrar</button>
                            <button
                                onClick={handleConfirm}
                                disabled={selected.size === 0 || busy}
                                className="px-4 py-2.5 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-600 text-white transition-all disabled:opacity-50"
                            >
                                Pagar seleccionadas
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function SuspensionTab({
    focusedMemberId, groupId, members, fees, loans, groupConfig, currentTime, getAvatarColor, handleSetMemberSuspension, handleDeletePendingFees, handleWaiveLoanInterest, handleConsolidateLoanCapital, handleSettleMemberSavings, handleUndoMemberAction, handleSendClosureReport
}: SuspensionTabProps) {
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(focusedMemberId || null);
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
            {focusedMemberId && selectedMember?.status === 'suspended' && <p className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Un socio suspendido no recibe cuotas nuevas ni avisos ordinarios. Si mantiene capital de préstamo pendiente, puede recibir un recordatorio semanal. Su historial se conserva.</p>}
            {!focusedMemberId && <div className="mb-6">
                <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                    <UserMinus className="w-8 h-8 text-rose-600" />
                    Suspensión de Socios
                </h2>
                <p className="text-slate-500 font-medium mt-1">
                    Revisa deudas y ahorros antes de suspender. Un socio suspendido no recibe cuotas nuevas ni avisos ordinarios; si debe capital de préstamo, puede recibir un recordatorio semanal. Su historial se conserva.
                </p>
            </div>}

            <div className={focusedMemberId ? 'grid grid-cols-1 gap-5' : 'grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5'}>
                {/* Member picker */}
                {!focusedMemberId && <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col max-h-[70vh]">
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

                        <div className={`rounded-2xl border p-4 flex items-center justify-between gap-4 ${activeLinkMode ? 'bg-indigo-50/60 border-indigo-200' : 'bg-white border-slate-200'}`}>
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
                                    <p className="text-[11px] font-semibold text-slate-400 truncate">
                                        {canLink ? linkedMembers.map(displayName).join(' · ') : 'Agrega cualquier socio del grupo para cruzar ahorro y deuda'}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    onClick={() => setLinkPickerOpen(true)}
                                    className="px-3.5 py-2 rounded-xl text-xs font-black bg-slate-100 hover:bg-slate-200 text-slate-600 transition-all"
                                >
                                    + Vincular miembro
                                </button>
                                {canLink && (
                                    <button
                                        onClick={() => setLinkMode(v => !v)}
                                        className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all ${activeLinkMode ? 'bg-indigo-600 hover:bg-indigo-700 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}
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
                                <p className="text-[11px] font-semibold text-amber-700/70 mt-0.5 max-w-md">
                                    Las multas y lo que se congele desde aquí (omitir aportes, condonar interés, liquidar ahorro, consolidar capital) se calculan a esta fecha, no a hoy -- útil si el cierre real del socio fue hace unos días.
                                </p>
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
                            {displaySummary.finesPaid > 0 && (
                                <p className="text-[11px] font-semibold text-slate-400 mt-2">
                                    Las multas ya pagadas se muestran aparte -- no forman parte del ahorro reclamable para "Pagar con ahorro".
                                </p>
                            )}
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

                        <div>
                            <div className="flex items-center justify-between gap-3 mb-3">
                                <h3 className="text-xs font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                                    <History className="w-3.5 h-3.5" />
                                    Historial Reciente {activeLinkMode ? '(familia)' : ''}
                                </h3>
                                <button
                                    onClick={handleSendReportClick}
                                    disabled={sendingReport}
                                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-all disabled:opacity-50"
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
