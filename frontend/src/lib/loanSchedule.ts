import { computeLoanSplit } from '@/utils/financialUtils';
import { fromCents, splitCents, toCents } from '@/utils/money';

/**
 * Vista previa del plan de pago de un préstamo, igual a lo que generará el backend al crearlo
 * (`LoansService.createLoanWithClient`): el capital se reparte en centavos y la última cuota
 * absorbe el redondeo (100 / 3 -> 33.33, 33.33, 33.34); el interés mensual sale de la fórmula
 * única `computeLoanSplit`. La usan el formulario del socio, la aprobación de solicitudes y
 * `LoanRequestModal`, para no repetir la fórmula en cada pantalla.
 */
export interface LoanScheduleRow {
    n: number;
    period: string; // 'YYYY-MM'
    capital: number;
    interest: number;
    total: number;
}

export interface LoanSchedule {
    rows: LoanScheduleRow[];
    monthly: number;       // cuota de la primera fila
    totalInterest: number;
    total: number;
}

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** 'YYYY-MM' -> 'Jul 2026'. */
export function periodShortLabel(period: string): string {
    const [y, m] = period.split('-');
    return `${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

/** Períodos de las cuotas: empiezan el mes siguiente a `from`. */
export function loanPeriodsFrom(from: Date, termMonths: number): string[] {
    return Array.from({ length: Math.max(0, termMonths) }, (_, k) => {
        const target = from.getMonth() + k + 1;
        const year = from.getFullYear() + Math.floor(target / 12);
        return `${year}-${String((target % 12) + 1).padStart(2, '0')}`;
    });
}

/**
 * Plazo máximo para un préstamo dado hoy: las cuotas empiezan el mes siguiente y el grupo
 * cierra en diciembre de su ciclo (backend: assertLoanWithinCycle). Sin ciclo, sin tope.
 */
export function maxLoanTermForCycle(cycleYear: number | undefined, now: Date): number {
    if (!cycleYear) return Infinity;
    return Math.max(0, (cycleYear - now.getFullYear()) * 12 + 11 - now.getMonth());
}

export function buildLoanSchedule(input: { amount: number; ratePercent: number; termMonths: number; from: Date }): LoanSchedule {
    const amount = Number(input.amount);
    const term = Math.floor(Number(input.termMonths));
    if (!(amount > 0) || !(term > 0)) return { rows: [], monthly: 0, totalInterest: 0, total: 0 };
    const capitalCents = splitCents(toCents(amount), term);
    const interestCents = toCents(computeLoanSplit({ amount, interest_rate: input.ratePercent, term_months: term }).interestPerMonth);
    const periods = loanPeriodsFrom(input.from, term);
    const rows = capitalCents.map((capital, i) => ({
        n: i + 1,
        period: periods[i],
        capital: fromCents(capital),
        interest: fromCents(interestCents),
        total: fromCents(capital + interestCents),
    }));
    return {
        rows,
        monthly: rows[0].total,
        totalInterest: fromCents(interestCents * term),
        total: fromCents(toCents(amount) + interestCents * term),
    };
}
