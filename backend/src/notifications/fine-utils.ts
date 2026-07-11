// Port de frontend/src/utils/financialUtils.ts -- mismas fórmulas, para que el cron de
// notificaciones automáticas (que no puede ejecutar código de React) calcule la multa
// exactamente igual que lo que el admin ve en Préstamos/Pagos/Notificaciones.

export interface FineConfig {
    fineType?: 'none' | 'fixed' | 'percentage_fixed' | 'daily_simple' | 'step_cumulative';
    fineAmount?: number | string;
    finePercentage?: number | string;
    fineDailyPercentage?: number | string;
    fineInitialPercentage?: number | string;
    fineDailyPercentageStep?: number | string;
}

export interface ChargeLike {
    type: string;
    status: string;
    due_date: string | Date;
    fine_exempt?: boolean;
}

export interface FineBaseChargeLike {
    type: string;
    amount: number | string;
    paid_amount?: number | string;
    fine_amount?: number | string;
}

export interface FineBaseLoanLike {
    amount: number | string;
    interest_rate: number | string;
}

// Monto base sobre el cual se calcula la multa de una cuota vencida. Antes existían 3
// convenciones distintas conviviendo en el código (amount - paid_amount, amount
// completo, interés teórico del préstamo) que podían dar multas distintas para la
// MISMA cuota según qué flujo la calculara -- ver plan "Valores Independientes".
// Regla única:
// - loan_payment con préstamo asociado: interés teórico mensual del préstamo
//   (loan.amount * loan.interest_rate/100) -- la multa de un préstamo es solo sobre el
//   interés, nunca sobre el capital (mismo criterio ya usado en LoansTab.tsx).
// - cualquier otro tipo (o loan_payment sin préstamo resuelto, fallback): saldo
//   pendiente de la cuota (amount - paid_amount) -- nunca se multa sobre lo ya pagado.
export const computeFineBase = (charge: FineBaseChargeLike, associatedLoan?: FineBaseLoanLike | null): number => {
    // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
    // finalizeSource en charges.service.ts) -- restar fine_amount evita calcular una
    // nueva multa sobre una base que en realidad ya está totalmente pendiente.
    const remainingBase = Number(charge.amount) - (Number(charge.paid_amount || 0) - Number(charge.fine_amount || 0));
    if (charge.type === 'loan_payment' && associatedLoan) {
        return Number(associatedLoan.amount) * (Number(associatedLoan.interest_rate) / 100);
    }
    return remainingBase;
};

export const getFineConfig = (chargeType: string, groupConfig: any): FineConfig => {
    const type = (chargeType || '').toLowerCase();
    // Una multa congelada (ver ChargesService.deletePendingFeesForMember) es ya el
    // monto final de la penalización -- no debe volver a generar multa sobre sí misma.
    if (type === 'fine') return { fineType: 'none' };
    if (type === 'agasajo') return groupConfig?.agasajo || {};
    if (type === 'loan_payment' || type === 'loan_interest' || type === 'préstamo' || type === 'prestamo') return groupConfig?.loans || {};
    if (type === 'extra_activity') return groupConfig?.extraActivity || groupConfig?.agasajo || {};
    return groupConfig?.fees || {};
};

export const checkOverdue = (charge: ChargeLike, currentTime: Date): boolean => {
    if (charge.status !== 'pending' && charge.status !== 'partial') return false;
    if (charge.type === 'adminFee' || charge.type === 'Gestión' || charge.type === 'fine' || charge.type === 'loan_capital') return false;
    // Cuota reabierta por una liquidación de ahorro (settleMemberSavings/
    // settleFamilySavings): se pagó a tiempo originalmente, un admin solo reasignó
    // ese dinero después -- nunca es "mora" real del socio.
    if (charge.fine_exempt) return false;

    const dueDate = new Date(charge.due_date);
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

export const calculateDaysOverdue = (dueDate: Date, currentTime: Date): number => {
    const dueNorm = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
    const nowNorm = new Date(currentTime.getFullYear(), currentTime.getMonth(), currentTime.getDate());
    if (nowNorm.getTime() <= dueNorm.getTime()) return 0;
    const diffTime = nowNorm.getTime() - dueNorm.getTime();
    return Math.floor(diffTime / (1000 * 60 * 60 * 24));
};

export const calculateFineFromDays = (baseAmount: number, daysOverdue: number, config: FineConfig): number => {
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
            const extraDays = Math.max(0, daysOverdue - 1);
            const dailyFine = baseAmount * (dailyStepPct / 100) * extraDays;
            return initialFine + dailyFine;
        }
        default:
            return 0;
    }
};

/** Línea explicando de dónde sale el monto de la multa (mismo desglose que ve el admin). */
export const buildFineBreakdownLine = (base: number, days: number, config: FineConfig, fine: number): string => {
    const fineType = config.fineType || 'none';
    switch (fineType) {
        case 'fixed':
            return `   ↳ Multa fija: $${(parseFloat(String(config.fineAmount)) || 0).toFixed(2)}`;
        case 'percentage_fixed': {
            const pct = parseFloat(String(config.finePercentage)) || 0;
            return `   ↳ Multa: $${base.toFixed(2)} × ${pct}% = $${fine.toFixed(2)}`;
        }
        case 'daily_simple': {
            const dailyPct = parseFloat(String(config.fineDailyPercentage)) || 0;
            return `   ↳ Multa: $${base.toFixed(2)} × ${dailyPct}%/día × ${days} días = $${fine.toFixed(2)}`;
        }
        case 'step_cumulative': {
            const initialPct = parseFloat(String(config.fineInitialPercentage)) || 0;
            const dailyPct = parseFloat(String(config.fineDailyPercentageStep)) || 0;
            const extraDays = Math.max(0, days - 1);
            const initialAmt = base * initialPct / 100;
            const dailyRate = base * dailyPct / 100;
            // El acumulado por atraso se calcula como (fine - initialAmt) en vez de
            // dailyRate*extraDays: así los montos mostrados SIEMPRE suman exacto al total,
            // sin el desfase de redondeo que da multiplicar la tasa diaria ya redondeada.
            const accruedAmt = fine - initialAmt;
            return `   ↳ Multa: $${initialAmt.toFixed(2)} inicial (${initialPct}%) + $${accruedAmt.toFixed(2)} por atraso (${dailyPct}%/día × ${extraDays} días, ≈ $${dailyRate.toFixed(2)}/día) = $${fine.toFixed(2)}`;
        }
        default:
            return '';
    }
};
