// Cálculos derivados de la página de grupo (antes cuerpos de useMemo en useGroupPageLogic.ts),
// movidos verbatim a funciones puras: mismo resultado, ahora testeables por separado.
import { Member, GroupDetails, Fee } from './types';
import type { GroupConfig, LoanRecord } from './types';
import { calculateFine, checkOverdue, calculateDaysOverdue, computeLoanSplit } from '@/utils/financialUtils';

export function computeFeesByMonth({
    currentTime,
    fees,
    members,
    groupConfig,
    loans,
    stableDayKey,
}: {
    currentTime: Date;
    fees: Fee[];
    members: GroupDetails['members'] | undefined;
    groupConfig: GroupConfig;
    loans: LoanRecord[];
    stableDayKey: string;
}) {
    // PRE-CALCULATE MAPS TO AVOID O(N^2)
    const memberMap = (members || []).reduce((m: any, gm: Member) => {
        m[gm.id] = gm;
        return m;
    }, {} as any);

    const loansMap = loans.reduce((m: any, l: any) => {
        m[l.id] = l;
        return m;
    }, {} as any);

    // Pre-indexed active loans by user_id
    const userActiveLoanMap = loans.reduce((m: any, l: any) => {
        if (l.status === 'active' || l.status === 'approved') {
            m[l.user_id] = l;
        }
        return m;
    }, {} as any);

    const today = new Date(stableDayKey);
    const currentTimeMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

    return fees.reduce((acc: any, fee: Fee) => {
        const period = fee.period;
        const userId = fee.user_id;

        let targetPeriod = period;
        if ((fee.type === 'agasajo' || fee.type === 'Agasajo') && (fee.status === 'pending' || fee.status === 'partial')) {
            if (period < currentTimeMonthKey) {
                targetPeriod = currentTimeMonthKey;
            }
        }

        if (!acc[targetPeriod]) {
            acc[targetPeriod] = {
                period: targetPeriod,
                members: {},
                totalAmount: 0,
                paidAmount: 0,
                summary: {
                    fee: { amount: 0, count: 0 },
                    agasajo: { amount: 0, count: 0 },
                    adminFee: { amount: 0, count: 0 },
                    fine: { amount: 0, count: 0 }
                }
            };
        }

        const memberInfo = memberMap[userId] || {} as Member;
        if (!acc[targetPeriod].members[userId]) {
            acc[targetPeriod].members[userId] = {
                id: userId,
                user_id: userId,
                cedula: memberInfo.cedula || '',
                family_head_id: memberInfo.family_head_id,
                first_name: fee.first_name || memberInfo.first_name || '',
                middle_name: fee.second_name || memberInfo.middle_name || '',
                last_name: fee.last_name || memberInfo.last_name || '',
                second_last_name: fee.second_last_name || memberInfo.second_last_name || '',
                telefono: fee.telefono || memberInfo.telefono,
                charges: {},
                totalAmount: 0,
                pendingAmount: 0,
                status: 'paid', // Default to paid, effectively updated below
                due_date: fee.due_date
            };
        }

        const m = acc[targetPeriod].members[userId];

        let effectiveStatus = fee.status;
        // Check overdue for BOTH pending and partial
        if (fee.status === 'pending' || fee.status === 'partial') {
            const isOverdue = checkOverdue(fee, currentTime);
            if (isOverdue) effectiveStatus = 'overdue';
        }

        let fineAmount = 0;
        let daysOverdue = 0;
        // loan_capital nunca genera multa (mismo criterio que financialUtils.ts checkOverdue).
        if (effectiveStatus === 'overdue' && fee.type !== 'adminFee' && fee.type !== 'loan_capital') {
            const dueDate = new Date(fee.due_date);
            daysOverdue = calculateDaysOverdue(dueDate, currentTime);

            // For loan_payment charges, fine is calculated on INTEREST only (not full cuota)
            if (fee.type === 'loan_payment') {
                // Optimized loan lookup using maps
                const loanId = fee.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
                const associatedLoan = loanId ? loansMap[loanId] : userActiveLoanMap[fee.user_id];
                if (associatedLoan) {
                    const { interestPerMonth } = computeLoanSplit(associatedLoan);
                    fineAmount = calculateFine(interestPerMonth, dueDate, fee.type, fee.rules_config ?? groupConfig, currentTime);
                } else {
                    fineAmount = calculateFine(Number(fee.amount), dueDate, fee.type, fee.rules_config ?? groupConfig, currentTime);
                }
            } else {
                fineAmount = calculateFine(Number(fee.amount), dueDate, fee.type, fee.rules_config ?? groupConfig, currentTime);
            }
        }

        const isSingletonType = ['fee', 'adminFee', 'admin_fee'].includes(fee.type);
        const chargeKey = isSingletonType ? fee.type : fee.id;

        m.charges[chargeKey] = {
            id: fee.id,
            amount: Number(fee.amount),
            paid_amount: Number(fee.paid_amount || 0),
            status: effectiveStatus,
            due_date: fee.due_date,
            paid_at: fee.paid_at,
            fine: Number(fee.fine_amount || 0) || fineAmount,
            daysOverdue: daysOverdue,
            notes: fee.notes,
            voucher_url: fee.voucher_url,
            vouchers: fee.vouchers || [],
            type: fee.type
        };

        if (effectiveStatus !== 'paid') {
            // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
            // finalizeSource en charges.service.ts).
            const currentDebt = Number(fee.amount) - (Number(fee.paid_amount || 0) - Number(fee.fine_amount || 0));
            m.pendingAmount += currentDebt + fineAmount;
        }

        if (effectiveStatus === 'overdue') m.status = 'overdue';
        else if (effectiveStatus === 'pending' && m.status !== 'overdue') m.status = 'pending';

        if (fee.type === 'fee' && fee.due_date) m.due_date = fee.due_date;

        acc[targetPeriod].totalAmount += Number(fee.amount);

        // Cumulative Payment Support for Summary
        const feePaid = Number(fee.paid_amount || (fee.status === 'paid' ? fee.amount : 0));
        const feeFinePaid = Number(fee.fine_amount || 0);
        const feeBasePaid = feePaid - feeFinePaid;

        if (feePaid > 0) {
            acc[targetPeriod].paidAmount += feePaid;
            if (acc[targetPeriod].summary[fee.type]) {
                acc[targetPeriod].summary[fee.type].amount += feeBasePaid;
                if (fee.status === 'paid') {
                    acc[targetPeriod].summary[fee.type].count += 1;
                }
            }
            if (feeFinePaid > 0) {
                acc[targetPeriod].summary.fine.amount += feeFinePaid;
                if (fee.status === 'paid') {
                    acc[targetPeriod].summary.fine.count += 1;
                }
            }
        }
        return acc;
    }, {});
}

export function computeGroupGlobalSummary({
    currentTime,
    fees,
    groupConfig,
    loans,
}: {
    currentTime: Date;
    fees: Fee[];
    groupConfig: GroupConfig;
    loans: LoanRecord[];
}) {
    return fees.reduce((acc, f) => {
        const amount = Number(f.amount);
        const status = f.status === 'paid' ? 'paid' : (new Date(f.due_date) < currentTime ? 'overdue' : 'pending');
        const paidAmount = Number(f.paid_amount || (f.status === 'paid' ? f.amount : 0));
        const finePaid = Number(f.fine_amount || 0);
        const basePaid = paidAmount - finePaid;

        // Money actually collected
        if (paidAmount > 0) {
            acc.paid.total += paidAmount;
            if (f.type === 'fee') { acc.paid.fees.amount += basePaid; if (f.status === 'paid') acc.paid.fees.count += 1; }
            else if (f.type === 'agasajo') { acc.paid.agasajo.amount += basePaid; if (f.status === 'paid') acc.paid.agasajo.count += 1; }
            else if (f.type === 'adminFee') { acc.paid.admin.amount += basePaid; if (f.status === 'paid') acc.paid.admin.count += 1; }
            if (finePaid > 0) { acc.paid.fines.amount += finePaid; if (f.status === 'paid') acc.paid.fines.count += 1; }
            // Una cuota type='fine' ya congelada ES la multa entera -- su fine_amount
            // siempre es 0 (esa columna es para la multa que se agrega ENCIMA de otro
            // cargo), así que sin este caso quedaba fuera del desglose de multas pagadas
            // aunque sí contaba en acc.paid.total.
            if (f.type === 'fine' && f.status === 'paid') { acc.paid.fines.amount += paidAmount; acc.paid.fines.count += 1; }
        }

        // Remaining debt
        if (f.status !== 'paid') {
            let finePending = 0;
            if (status === 'overdue' && f.type !== 'adminFee' && f.type !== 'loan_capital') {
                if (f.type === 'loan_payment') {
                    const loanId = f.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
                    const associatedLoan = loanId
                        ? loans.find((l: any) => l.id === loanId)
                        : loans.find((l: any) => l.user_id === f.user_id && (l.status === 'active' || l.status === 'approved'));
                    if (associatedLoan) {
                        const { interestPerMonth } = computeLoanSplit(associatedLoan);
                        finePending = calculateFine(interestPerMonth, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
                    } else {
                        finePending = calculateFine(amount, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
                    }
                } else {
                    finePending = calculateFine(amount, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
                }
            }
            // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
            // finalizeSource en charges.service.ts).
            const remainingBase = amount - (Number(f.paid_amount || 0) - Number(f.fine_amount || 0));

            acc.pending.total += remainingBase + finePending;
            if (f.type === 'fee') { acc.pending.fees.amount += remainingBase; acc.pending.fees.count += 1; }
            else if (f.type === 'agasajo') { acc.pending.agasajo.amount += remainingBase; acc.pending.agasajo.count += 1; }
            else if (f.type === 'adminFee') { acc.pending.admin.amount += remainingBase; acc.pending.admin.count += 1; }
            if (finePending > 0) { acc.pending.fines.amount += finePending; acc.pending.fines.count += 1; }
        }

        return acc;
    }, {
        paid: { total: 0, fees: { amount: 0, count: 0 }, agasajo: { amount: 0, count: 0 }, fines: { amount: 0, count: 0 }, admin: { amount: 0, count: 0 } },
        pending: { total: 0, fees: { amount: 0, count: 0 }, agasajo: { amount: 0, count: 0 }, fines: { amount: 0, count: 0 }, admin: { amount: 0, count: 0 } }
    });
}

export function computePeriodData({
    currentMonthKey,
    feesByMonth,
    members,
}: {
    currentMonthKey: string;
    feesByMonth: ReturnType<typeof computeFeesByMonth>;
    members: GroupDetails['members'] | undefined;
}) {
    let data: any = {
        members: {},
        totalAmount: 0,
        paidAmount: 0,
        summary: { fee: { amount: 0, count: 0 }, agasajo: { amount: 0, count: 0 }, adminFee: { amount: 0, count: 0 }, fine: { amount: 0, count: 0 } }
    };

    if (members) {
        members.forEach((m: Member) => {
            data.members[m.id] = {
                ...m,
                user_id: m.id,
                charges: {},
                totalAmount: 0,
                pendingAmount: 0,
                status: 'pending'
            };
        });
    }

    if (feesByMonth[currentMonthKey]) {
        const monthData = feesByMonth[currentMonthKey];
        data.totalAmount = monthData.totalAmount;
        data.paidAmount = monthData.paidAmount;
        data.summary = monthData.summary;

        Object.keys(monthData.members).forEach(uid => {
            if (data.members[uid]) {
                data.members[uid].charges = monthData.members[uid].charges;
                data.members[uid].totalAmount = monthData.members[uid].totalAmount;
                data.members[uid].pendingAmount = monthData.members[uid].pendingAmount;
                data.members[uid].status = monthData.members[uid].status;
                data.members[uid].due_date = monthData.members[uid].due_date;
            }
        });
    }
    return data;
}

export function computeMemberGlobalPending({
    fees,
    groupConfig,
    loans,
    stableDayKey,
}: {
    fees: Fee[];
    groupConfig: GroupConfig;
    loans: LoanRecord[];
    stableDayKey: string;
}) {
    // PRE-CALCULATE MAPS
    const loansMap = loans.reduce((m: any, l: any) => {
        m[l.id] = l;
        return m;
    }, {} as any);

    const userActiveLoanMap = loans.reduce((m: any, l: any) => {
        if (l.status === 'active' || l.status === 'approved') {
            m[l.user_id] = l;
        }
        return m;
    }, {} as any);

    return fees.reduce((acc, fee) => {
        if (fee.status !== 'paid') {
            const amount = Number(fee.amount);
            // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
            // finalizeSource en charges.service.ts).
            const paid = Number(fee.paid_amount || 0) - Number(fee.fine_amount || 0);
            const remaining = amount - paid;

            // Calculate fine if overdue (but NOT for adminFee)
            let fine = 0;
            const dueDate = new Date(fee.due_date);
            // Check overdue for pending AND partial
            const isOverdue = (fee.status === 'pending' || fee.status === 'partial') && (
                new Date(stableDayKey) > dueDate
            );

            if (isOverdue && fee.type !== 'adminFee' && fee.type !== 'loan_capital') {
                if (fee.type === 'loan_payment') {
                    const loanId = fee.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
                    const associatedLoan = loanId ? loansMap[loanId] : userActiveLoanMap[fee.user_id];
                    if (associatedLoan) {
                        const { interestPerMonth } = computeLoanSplit(associatedLoan);
                        fine = calculateFine(interestPerMonth, dueDate, fee.type, fee.rules_config ?? groupConfig, new Date(stableDayKey));
                    } else {
                        fine = calculateFine(amount, dueDate, fee.type, fee.rules_config ?? groupConfig, new Date(stableDayKey));
                    }
                } else {
                    fine = calculateFine(amount, dueDate, fee.type, fee.rules_config ?? groupConfig, new Date(stableDayKey));
                }
            }

            if (!acc[fee.user_id]) acc[fee.user_id] = 0;
            acc[fee.user_id] += remaining + fine;
        }
        return acc;
    }, {} as Record<string, number>);
}

export function computeSortedMembers({
    feeSearchQuery,
    memberGlobalPending,
    periodMembers,
}: {
    feeSearchQuery: string;
    memberGlobalPending: Record<string, number>;
    periodMembers: ReturnType<typeof computePeriodData>['members'];
}) {
    return (Object.values(periodMembers) as any[])
        .map((m: any) => {
            // Calculate Monthly Pending (Only for current displayed month)
            const feeCharge = m.charges['fee'];
            // For Agasajo, filter all charges of that type
            const agasajoCharges = Object.values(m.charges).filter((c: any) => c.type === 'agasajo' || c.type === 'Agasajo');
            const adminCharge = m.charges['adminFee'] || m.charges['admin_fee'];

            let monthlyPending = 0;

            // charge.fine es una etiqueta informativa de doble uso: en una cuota YA
            // pagada es la multa que ya se cobró como parte del pago (histórico, no una
            // deuda); en una cuota pendiente es la multa en vivo aún por cobrar. Sumarla
            // sin distinguir infla "Pendiente" con una multa que ya se pagó y marca la
            // fila como "Atrasado" aunque el pago (base + multa) ya esté completo.
            // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
            // finalizeSource en charges.service.ts) -- restar fine_amount evita
            // subestimar lo pendiente de un cargo tocado por una liquidación.
            if (feeCharge) {
                const feeFine = feeCharge.status === 'paid' ? 0 : Number(feeCharge.fine || 0);
                monthlyPending += Math.max(0, Number(feeCharge.amount) - (Number(feeCharge.paid_amount || 0) - Number(feeCharge.fine_amount || 0))) + feeFine;
            }

            agasajoCharges.forEach((agasajoCharge: any) => {
                const agasajoFine = agasajoCharge.status === 'paid' ? 0 : Number(agasajoCharge.fine || 0);
                monthlyPending += Math.max(0, Number(agasajoCharge.amount) - (Number(agasajoCharge.paid_amount || 0) - Number(agasajoCharge.fine_amount || 0))) + agasajoFine;
            });

            if (adminCharge) {
                monthlyPending += Math.max(0, Number(adminCharge.amount) - Number(adminCharge.paid_amount || 0)); // No fine for admin
            }

            const allPaid = monthlyPending <= 0;
            // Use first agasajo as representative if needed, or fee
            const mainCharge = feeCharge || agasajoCharges[0] || adminCharge;

            return {
                ...m,
                totalGlobalPending: memberGlobalPending[m.user_id] || 0,
                totalPending: monthlyPending,
                monthlyPending: monthlyPending,
                allPaid: allPaid,
                hasVoucher: !!mainCharge?.voucher_url,
                voucher_url: mainCharge?.voucher_url,
                paid_at: mainCharge?.paid_at,
                chargeIds: Object.values(m.charges).map((c: any) => c.id),
                vouchers: mainCharge?.vouchers || []
            };
        })
        .filter((m: any) => {
            if (!feeSearchQuery) return true;
            const fullName = `${m.last_name} ${m.second_last_name} ${m.first_name} ${m.middle_name}`.toLowerCase();
            const searchTerms = feeSearchQuery.toLowerCase().split(' ').filter(term => term.length > 0);
            return searchTerms.every(term => fullName.includes(term)) || (m.telefono || '').includes(feeSearchQuery);
        })
        .sort((a: any, b: any) => {
            const nameA = `${a.last_name} ${a.second_last_name} ${a.first_name} ${a.middle_name}`.toLowerCase();
            const nameB = `${b.last_name} ${b.second_last_name} ${b.first_name} ${b.middle_name}`.toLowerCase();
            return nameA.localeCompare(nameB);
        }) as Member[];
}

export function computeLoanChargesMonthly({
    fees,
    selectedLoanMonthDate,
}: {
    fees: Fee[];
    selectedLoanMonthDate: Date;
}) {
    const period = `${selectedLoanMonthDate.getFullYear()}-${String(selectedLoanMonthDate.getMonth() + 1).padStart(2, '0')}`;
    return fees.filter(f => ['loan_payment', 'loan_capital', 'loan_interest'].includes(f.type) && f.period === period);
}

export function computeMonthlyCashFlow({
    fees,
    selectedMonthDate,
}: {
    fees: Fee[];
    selectedMonthDate: Date;
}) {
    const startOfMonth = new Date(selectedMonthDate.getFullYear(), selectedMonthDate.getMonth(), 1);
    const endOfMonth = new Date(selectedMonthDate.getFullYear(), selectedMonthDate.getMonth() + 1, 0, 23, 59, 59);

    return fees.reduce((acc, fee) => {
        if (fee.paid_at) {
            // Adjust for timezone if necessary, but usually strings like '2023-01-01' are parsed as UTC.
            // Assuming paid_at is ISO string.
            const paymentDate = new Date(fee.paid_at);

            if (paymentDate >= startOfMonth && paymentDate <= endOfMonth) {
                const amount = Number(fee.paid_amount || 0); // Use paid_amount derived from transaction
                if (fee.type === 'fee') acc.fee += amount;
                else if (fee.type === 'agasajo') acc.agasajo += amount;
                else if (fee.type === 'adminFee' || fee.type === 'admin_fee') acc.adminFee += amount;
            }
        }
        // Fallback for fees paid in full but maybe missing paid_at in some legacy imports? 
        // If status is paid and no paid_at, we might miss it. But we must rely on paid_at for "when".
        // If the user manually marks as paid without a date, it might default to "now" or "due_date".
        // We'll stick to paid_at check.
        return acc;
    }, { fee: 0, agasajo: 0, adminFee: 0 });
}
