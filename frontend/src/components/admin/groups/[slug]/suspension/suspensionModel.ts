import { roundMoney } from '@/utils/money';
import { useMemo } from 'react';
import { calculateFine, checkOverdue } from '@/utils/financialUtils';
import { formatMemberName } from '@/lib/memberName';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';

// Cálculo puro del panel de Suspensión (extraído de SuspensionTab.tsx sin cambios de lógica).

// Mismo redondeo a centavos que ChargesService.roundCents en backend -- evita que la
// simulación en vivo del modal diverja del backend por arrastre de flotantes.
export const roundCents = (n: number) => roundMoney(n);

export const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const displayName = (m: Member) => formatMemberName(m).toLowerCase();

// Mismo patrón plano que MemberPaymentPanel.tsx getFamilyInfo/getFamilyMembers:
// jefe + dependientes directos, sin resolver cadenas de más de un nivel (no
// existen hoy en ningún otro lugar de la app). Devuelve [member] solo si no
// tiene relación familiar.
export function getFamilyMembers(memberId: string, allMembers: Member[]): Member[] {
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
export function computeMemberSuspension(member: Member, fees: Fee[], loans: any[], groupConfig: any, currentTime: Date) {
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
                    const fine = calculateFine(fineBase, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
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
                    const fine = calculateFine(remainingBase, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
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
                const fine = calculateFine(amount, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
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

export function useMemberSuspensionSummary(member: Member | null, fees: Fee[], loans: any[], groupConfig: any, currentTime: Date) {
    return useMemo(() => {
        if (!member) return null;
        return computeMemberSuspension(member, fees, loans, groupConfig, currentTime);
    }, [member, fees, loans, groupConfig, currentTime]);
}

// Suma el desglose de computeMemberSuspension a través de todos los miembros de
// una familia -- mismos campos que el resumen individual, más un desglose por
// socio (memberBreakdown) para mostrar transparencia en la vista conjunta.
export function useFamilySuspensionSummary(familyMembers: Member[], fees: Fee[], loans: any[], groupConfig: any, currentTime: Date) {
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

export interface ItemModalCharge {
    id: string; period: string; due_date: string; amount: number; paid_amount: number; status: string; ownerId: string; ownerName: string; fine: number;
}

// Cuotas individuales fee/agasajo/adminFee de una persona o familia, separadas
// pagadas vs pendientes, para el modal de detalle por ítem donde el admin elige
// puntualmente cuáles "Omitir" en vez de un botón de "eliminar todas". La multa se
// calcula en vivo solo para mostrarla -- si tiene multa y se omite, el backend la
// congela en un cargo type='fine' aparte (ver ChargesService.deletePendingFeesForMember).
export function buildItemModalCharges(type: 'fee' | 'agasajo' | 'adminFee', people: Member[], fees: Fee[], groupConfig: any, currentTime: Date): { paid: ItemModalCharge[]; pending: ItemModalCharge[] } {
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
            ? calculateFine(Number(f.amount) - trueBasePaid, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime)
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

export interface LoanInterestRow {
    chargeId: string; loanId: string; period: string; capitalPortion: number; interestPortion: number; ownerId: string; ownerName: string;
}

// Igual desglose capital/interés por cuota que computeMemberSuspension, pero a
// nivel de cada cargo individual (no sumado) -- necesario para que el modal
// permita condonar el interés de una cuota puntual sin tocar las demás.
export function buildLoanInterestRows(people: Member[], fees: Fee[], loans: any[], currentTime: Date): LoanInterestRow[] {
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

export const ITEM_MODAL_LABELS: Record<'fee' | 'agasajo' | 'adminFee', string> = {
    fee: 'Aportes', agasajo: 'Agasajo', adminFee: 'Administrativo',
};

export interface PayableRow {
    id: string; type: 'fee' | 'agasajo' | 'adminFee' | 'loan_payment' | 'loan_capital' | 'loan_interest' | 'fine';
    period: string; displayLabel: string; due_date: string; owed: number; base: number; fine: number;
    ownerId: string; ownerName: string;
}

export const PAYABLE_TYPE_LABELS: Record<PayableRow['type'], string> = {
    fee: 'Aporte', agasajo: 'Agasajo', adminFee: 'Administrativo', loan_payment: 'Préstamo',
    loan_capital: 'Capital Préstamo', loan_interest: 'Interés Préstamo', fine: 'Multa',
};

// Mismas etiquetas que ya usan las tarjetas de "Valores Pendientes" (Aportes,
// Agasajo, Administrativo, ...) -- encabezados de sección, no pluralización genérica.
export const PAYABLE_SECTION_LABELS: Record<PayableRow['type'], string> = {
    fee: 'Aportes', agasajo: 'Agasajo', adminFee: 'Administrativo', loan_payment: 'Préstamos',
    loan_capital: 'Capital Préstamos', loan_interest: 'Interés Préstamos', fine: 'Multas',
};

// Orden de secciones del modal (mismo criterio visual que las tarjetas de
// "Valores Pendientes"): agrupar por tipo en vez de una lista plana intercalada
// por fecha de vencimiento, que resultaba difícil de escanear con familias.
export const PAYABLE_TYPE_ORDER: PayableRow['type'][] = ['fee', 'agasajo', 'adminFee', 'loan_payment', 'loan_capital', 'loan_interest', 'fine'];

// Mismo cálculo de deuda + multa por cargo que ChargesService.settleMemberSavings
// (fineBase = interés teórico mensual del préstamo para loan_payment, si no, el
// propio saldo pendiente) -- para que lo que ve el admin en el modal coincida
// exactamente con lo que el backend va a cobrar al confirmar.
export function buildPayableCharges(people: Member[], fees: Fee[], loans: any[], groupConfig: any, currentTime: Date): PayableRow[] {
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
            fine = calculateFine(fineBase, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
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
