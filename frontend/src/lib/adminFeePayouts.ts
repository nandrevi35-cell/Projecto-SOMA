// Pago de la gestión al administrador (docs/pago-de-gestion.md): tipos y cálculos puros del
// panel del modal de Gestión. El dinero en centavos con utils/money (nunca Math.round a mano).
import { fromCents, toCents } from '@/utils/money';

export interface AdminFeePayoutItem {
    id: string;
    chargeId: string;
    userId: string;
    fullName: string;
    amount: number;
    paidBefore: number;
    fromFee: number;
    fromAgasajo: number;
    fromFund: number;
    /** Lo que aún debe de esa gestión (anticipo abierto). */
    outstanding: number;
    outstandingSavings: number;
    outstandingFund: number;
}

export interface AdminFeePayout {
    id: string;
    period: string;
    total: number;
    paid: number;
    coveredSavings: number;
    coveredFund: number;
    paidOn: string;
    createdAt: string;
    reversedAt: string | null;
    reverseReason: string | null;
    recipientName: string;
    items: AdminFeePayoutItem[];
}

export interface AdminFeePayoutOverview {
    config: { enabled: boolean; recipientUserId: string | null; since: string | null };
    cycleYear: number;
    recipients: { userId: string; fullName: string }[];
    nextCutAfter: string | null;
    today: string;
    payouts: AdminFeePayout[];
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "2027-01" → "enero 2027". */
export const periodLabel = (period: string): string => `${MONTHS[Number(period.slice(5, 7)) - 1] ?? period} ${period.slice(0, 4)}`;

/** Los 12 meses del ciclo, para elegir desde cuándo se entrega la gestión. */
export const cycleMonths = (year: number): { value: string; label: string }[] =>
    MONTHS.map((name, i) => ({ value: `${year}-${String(i + 1).padStart(2, '0')}`, label: `${name[0].toUpperCase()}${name.slice(1)} ${year}` }));

/**
 * Día del corte que sigue: el día siguiente al vencimiento más cercano todavía sin liquidar
 * (el vencimiento llega como fin de día de Ecuador en UTC). Devuelve AAAA-MM-DD de Ecuador.
 */
export function nextCutDay(nextDue: string | null): string | null {
    if (!nextDue) return null;
    const due = new Date(nextDue);
    if (Number.isNaN(due.getTime())) return null;
    const ecuadorDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(due);
    const [y, m, d] = ecuadorDay.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

export interface PayoutSegment {
    key: 'paid' | 'savings' | 'fund';
    label: string;
    amount: number;
    /** Porcentaje del total, para el ancho de la barra. */
    pct: number;
}

/** De dónde salió el total de una liquidación: pagado, ahorro de los socios y dinero del grupo. */
export function payoutSegments(payout: Pick<AdminFeePayout, 'total' | 'paid' | 'coveredSavings' | 'coveredFund'>): PayoutSegment[] {
    const total = toCents(payout.total);
    const parts: Array<[PayoutSegment['key'], string, number]> = [
        ['paid', 'Pagada por los socios', payout.paid],
        ['savings', 'Cubierta con su ahorro', payout.coveredSavings],
        ['fund', 'Puesta por el grupo', payout.coveredFund],
    ];
    return parts
        .filter(([, , amount]) => toCents(amount) > 0)
        .map(([key, label, amount]) => ({ key, label, amount, pct: total > 0 ? (toCents(amount) / total) * 100 : 0 }));
}

/** Cuánto de una liquidación todavía deben los socios (ya volvió lo que pagaron después). */
export function payoutOutstanding(payout: Pick<AdminFeePayout, 'items' | 'reversedAt'>): { amount: number; members: number } {
    if (payout.reversedAt) return { amount: 0, members: 0 };
    const owing = payout.items.filter((i) => toCents(i.outstanding) > 0);
    return { amount: fromCents(owing.reduce((sum, i) => sum + toCents(i.outstanding), 0)), members: owing.length };
}

export type ItemState = 'paid' | 'owing' | 'repaid';

/** Cada socio de una liquidación: pagó a tiempo, todavía la debe, o la pagó después del corte. */
export function itemState(item: AdminFeePayoutItem): ItemState {
    if (toCents(item.paidBefore) >= toCents(item.amount)) return 'paid';
    return toCents(item.outstanding) > 0 ? 'owing' : 'repaid';
}

/** Total entregado en el ciclo (sin las liquidaciones revertidas). */
export function deliveredTotal(payouts: AdminFeePayout[]): number {
    return fromCents(payouts.filter((p) => !p.reversedAt).reduce((sum, p) => sum + toCents(p.total), 0));
}
