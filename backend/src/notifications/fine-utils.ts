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
    interest_waived?: boolean;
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

// Instante UTC que corresponde a las 23:59:59.999 en Ecuador (UTC-5, sin horario de
// verano) del día dado. `new Date(y, m, d).setHours(23,59,59,999)` NO sirve para esto:
// usa la zona horaria del proceso Node (típicamente UTC en el contenedor), así que el
// "fin de día" quedaba 5 horas antes de la medianoche real de Ecuador -- un pago hecho
// a las 9pm Ecuador del día de vencimiento ya se marcaba como atrasado y generaba multa.
// Mismo patrón que ecuadorParts()/dayStart en notification-automation.service.ts.
export const ecuadorEndOfDayUTC = (year: number, month0: number, day: number): Date =>
    new Date(Date.UTC(year, month0, day + 1, 5, 0, 0, 0) - 1);

// Año/mes/día calendario en Ecuador (UTC-5) para un instante dado, sin importar en qué
// zona horaria corra el proceso. checkOverdue/calculateDaysOverdue usaban antes
// dueDate.getFullYear()/getMonth()/getDate(), que leen la hora LOCAL DEL PROCESO -- en
// el contenedor de producción eso es UTC, no Ecuador. Un pago llegado a las 9pm Ecuador
// del día de vencimiento ya caía en el día calendario UTC siguiente y se marcaba
// atrasado 3 horas antes de la medianoche real de Ecuador. Mismo patrón que
// ecuadorParts() en notification-automation.service.ts.
export const ecuadorYMD = (d: Date): { y: number; m: number; day: number } => {
    const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
    });
    const parts = fmt.formatToParts(d);
    const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
    return { y: get('year'), m: get('month') - 1, day: get('day') };
};

export const ecuadorPeriodKey = (d: Date = new Date()): string => {
    const { y, m } = ecuadorYMD(d);
    return `${y}-${String(m + 1).padStart(2, '0')}`;
};

export const checkOverdue = (charge: ChargeLike, currentTime: Date): boolean => {
    if (charge.fine_exempt || charge.interest_waived) return false;
    if (charge.status !== 'pending' && charge.status !== 'partial') return false;
    if (charge.type === 'adminFee' || charge.type === 'Gestión' || charge.type === 'fine' || charge.type === 'loan_capital') return false;

    const due = ecuadorYMD(new Date(charge.due_date));
    const cur = ecuadorYMD(currentTime);

    return cur.y > due.y ||
        (cur.y === due.y && cur.m > due.m) ||
        (cur.y === due.y && cur.m === due.m && cur.day > due.day);
};

export const calculateDaysOverdue = (dueDate: Date, currentTime: Date): number => {
    const due = ecuadorYMD(dueDate);
    const cur = ecuadorYMD(currentTime);
    const dueNorm = Date.UTC(due.y, due.m, due.day);
    const curNorm = Date.UTC(cur.y, cur.m, cur.day);
    if (curNorm <= dueNorm) return 0;
    return Math.floor((curNorm - dueNorm) / (1000 * 60 * 60 * 24));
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
