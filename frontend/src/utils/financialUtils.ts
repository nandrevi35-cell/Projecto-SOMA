
import { Fee } from '@/app/admin/groups/[slug]/types';

// Types for configuration to avoid 'any' where possible
interface FineConfig {
    fineType: 'none' | 'fixed' | 'percentage_fixed' | 'daily_simple' | 'step_cumulative';
    fineAmount?: number | string;
    finePercentage?: number | string;
    fineDailyPercentage?: number | string;
    fineInitialPercentage?: number | string;
    fineDailyPercentageStep?: number | string;
}

export interface LoanLike {
    amount: number | string;
    interest_rate: number | string;
    term_months: number | string;
}

export interface LoanSplit {
    capitalPerMonth: number;
    interestPerMonth: number;
    totalPerMonth: number;
}

/**
 * Fórmula única de "cuota plana" de un préstamo (capital repartido en partes iguales
 * sobre el plazo, interés fijo mensual sobre el capital). Antes esta misma fórmula
 * estaba duplicada de forma independiente en ~8 sitios del frontend -- ver plan
 * "Valores Independientes". Debe coincidir con `computeLoanSplit` del backend
 * (backend/src/charges/loan-math.ts).
 */
export const computeLoanSplit = (loan: LoanLike): LoanSplit => {
    const amount = Number(loan.amount);
    const rate = Number(loan.interest_rate);
    const termMonths = Number(loan.term_months) || 1;

    const capitalPerMonth = amount / termMonths;
    const interestPerMonth = amount * (rate / 100);

    return { capitalPerMonth, interestPerMonth, totalPerMonth: capitalPerMonth + interestPerMonth };
};

/**
 * Helper to get the correct fine configuration based on charge type.
 */
export const getFineConfig = (chargeType: string, groupConfig: any): FineConfig => {
    const type = chargeType.toLowerCase();
    // Una multa congelada (ver ChargesService.deletePendingFeesForMember en el backend)
    // es ya el monto final de la penalización -- no debe volver a generar multa sobre sí misma.
    if (type === 'fine') return { fineType: 'none' };
    if (type === 'agasajo') return groupConfig.agasajo || {};
    if (type === 'loan_payment' || type === 'loan_interest' || type === 'préstamo' || type === 'prestamo') return groupConfig.loans || {};
    if (type === 'extra_activity') return groupConfig.extraActivity || groupConfig.agasajo || {};
    // Default to fees for 'fee', 'monthly', 'aporte', or unknowns (safest fallback)
    return groupConfig.fees || {};
};

/**
 * Check if a fee is overdue relative to a specific time (usually global System Clock).
 * Returns true only if status is pending/partial AND current date > due date.
 */
export const checkOverdue = (fee: Fee, currentTime: Date): boolean => {
    if (fee.status !== 'pending' && fee.status !== 'partial') return false;
    if (fee.type === 'adminFee' || fee.type === 'Gestión' || fee.type === 'fine' || fee.type === 'loan_capital') return false; // Admin fees / multas congeladas no generan multa propia
    // Cuota reabierta por una liquidación de ahorro (settleMemberSavings/
    // settleFamilySavings): se pagó a tiempo originalmente, un admin solo reasignó
    // ese dinero después -- nunca es "mora" real del socio.
    if (fee.fine_exempt) return false;

    const dueDate = new Date(fee.due_date);
    const dueYear = dueDate.getFullYear();
    const dueMonth = dueDate.getMonth();
    const dueDay = dueDate.getDate();

    const currentYear = currentTime.getFullYear();
    const currentMonth = currentTime.getMonth();
    const currentDay = currentTime.getDate();

    return currentYear > dueYear ||
        (currentYear === dueYear && currentMonth > dueMonth) ||
        (currentYear === dueYear && currentMonth === dueMonth && currentDay > dueDay);
};

/**
 * Calculate the number of days a charge is overdue.
 */
export const calculateDaysOverdue = (dueDate: Date, currentTime: Date): number => {
    const dueNorm = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
    const nowNorm = new Date(currentTime.getFullYear(), currentTime.getMonth(), currentTime.getDate());

    // If debt is not overdue (now <= due), return 0
    if (nowNorm.getTime() <= dueNorm.getTime()) return 0;

    const diffTime = nowNorm.getTime() - dueNorm.getTime();
    return Math.floor(diffTime / (1000 * 60 * 60 * 24));
};

/**
 * Core mathematical logic for calculating fine amount based on days overdue.
 * Can be used by simulation (passing arbitrary days) or real calculation.
 */
export const calculateFineFromDays = (
    baseAmount: number,
    daysOverdue: number,
    config: FineConfig
): number => {
    if (daysOverdue <= 0) return 0;

    const fineType = config.fineType || 'none';
    if (fineType === 'none') return 0;

    switch (fineType) {
        case 'fixed':
            return parseFloat(String(config.fineAmount)) || 0;

        case 'percentage_fixed': {
            const pct = parseFloat(String(config.finePercentage)) || 0;
            return baseAmount * (pct / 100);
        }

        case 'daily_simple': {
            const dailyPct = parseFloat(String(config.fineDailyPercentage)) || 0;
            return baseAmount * (dailyPct / 100) * daysOverdue;
        }

        case 'step_cumulative': {
            const initialPct = parseFloat(String(config.fineInitialPercentage)) || 0;
            const dailyStepPct = parseFloat(String(config.fineDailyPercentageStep)) || 0;

            const initialFine = baseAmount * (initialPct / 100);
            // First day is covered by initialPct? Usually yes. 
            // "Initial % + (Days-1) * Daily%"
            const extraDays = Math.max(0, daysOverdue - 1);
            const dailyFine = baseAmount * (dailyStepPct / 100) * extraDays;

            return initialFine + dailyFine;
        }

        default:
            return 0;
    }
};

/**
 * Main function to calculate fine for a specific charge.
 * Combines config lookup, overdue check (days calc), and math.
 */
export const calculateFine = (
    chargeAmount: number,
    dueDate: Date,
    chargeType: string,
    groupConfig: any,
    currentTime: Date
): number => {
    // 1. Get Config
    const config = getFineConfig(chargeType, groupConfig);

    // 2. Calculate Days (always positive or zero)
    const days = calculateDaysOverdue(dueDate, currentTime);

    // 3. Calculate Amount
    return calculateFineFromDays(chargeAmount, days, config);
};
