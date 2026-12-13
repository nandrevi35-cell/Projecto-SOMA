// Reglas puras de «pagar un egreso con el ahorro de un socio» (docs/pago-de-egreso-con-ahorro.md).
import { fromCents, toCents } from '../common/money';

const ecuadorYearMonth = (date: Date): { y: number; m: number } => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit' })
        .formatToParts(date);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return { y: get('year'), m: get('month') };
};

export interface SavingsWindowInput {
    cycleYear: number;
    capitalBooks: boolean;
    /** Estado del cierre del ciclo (`annual_closeouts.status`), o null si aún no hay borrador. */
    closeoutStatus: string | null;
    now: Date;
}

/**
 * ¿Se puede pagar hoy un egreso con ahorro? Solo desde diciembre del ciclo (en Ecuador): antes,
 * ese ahorro todavía pesaba en el reparto de interés de los meses que faltan. Nunca con el cierre
 * aprobado (sus montos ya están congelados) ni en grupos con bolsas de capital, donde el ahorro
 * puede estar prestado (eso se haría por las bolsas, no aquí).
 */
export function savingsPaymentBlocker(input: SavingsWindowInput): string | null {
    if (input.capitalBooks) return 'En grupos con bolsas de capital el ahorro puede estar prestado: este pago no está disponible.';
    if (input.closeoutStatus === 'frozen') return 'El cierre del ciclo ya está aprobado: sus montos no cambian.';
    const { y, m } = ecuadorYearMonth(input.now);
    if (y < input.cycleYear || (y === input.cycleYear && m < 12)) {
        return `Se puede desde diciembre de ${input.cycleYear}, cuando el ahorro ya no genera interés.`;
    }
    return null;
}

/**
 * Ahorro de cuota que un socio todavía puede usar: lo que se le devolvería en el cierre (base
 * pagada de sus cuotas menos traspasos), menos la gestión que se cubrió con él y lo que ya usó
 * para pagar otros egresos. En dólares, nunca negativo.
 */
export function availableFeeSavings(refundable: number, adminFeeAdvance: number, alreadyUsed: number): number {
    return fromCents(Math.max(0, toCents(refundable) - toCents(adminFeeAdvance) - toCents(alreadyUsed)));
}
