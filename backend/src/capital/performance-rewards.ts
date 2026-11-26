// Premios por buen desempeño (docs/ahorro-extra.md §2.9). Puro y en centavos: lo usará el cierre
// anual de los grupos 2027+ (fase 3). En diciembre se separa un % del interés del año como fondo
// de premios; cada bolsa aporta el mismo % de lo que ganó (extra y Fondo SOMA incluidos) y el admin
// lo reparte entre los socios que elige.
import { FundingBucket, largestRemainder } from './capital-funding';

export interface EarnedInterest {
    /** null = Fondo SOMA (lo que ganó como financiador de último recurso). */
    userId: string | null;
    bucket: FundingBucket;
    cents: number;
}

export interface RewardContribution extends EarnedInterest {
    /** Lo que esta bolsa aporta al fondo de premios. */
    contributionCents: number;
}

export interface RewardPool {
    totalEarnedCents: number;
    poolCents: number;
    contributions: RewardContribution[];
}

const keyOf = (row: { userId: string | null; bucket: FundingBucket }) => `${row.bucket}|${row.userId ?? ''}`;

/**
 * Fondo de premios = `percent` × interés total, redondeado a centavos. Los aportes se reparten
 * en proporción a lo ganado por cada bolsa con mayor resto, así suman exacto el fondo y ninguna
 * bolsa aporta más de lo que ganó.
 */
export function computeRewardPool(earned: EarnedInterest[], percent: number): RewardPool {
    const p = Math.min(100, Math.max(0, Number(percent) || 0));
    const weights: Record<string, number> = {};
    for (const row of earned) {
        if (row.cents > 0) weights[keyOf(row)] = (weights[keyOf(row)] ?? 0) + row.cents;
    }
    const totalEarnedCents = Object.values(weights).reduce((sum, c) => sum + c, 0);
    const poolCents = Math.round((totalEarnedCents * p) / 100);
    const shares = largestRemainder(poolCents, weights);
    const seen = new Set<string>();
    const contributions: RewardContribution[] = [];
    for (const row of earned) {
        const key = keyOf(row);
        if (seen.has(key)) continue;
        seen.add(key);
        contributions.push({ userId: row.userId, bucket: row.bucket, cents: weights[key] ?? 0, contributionCents: shares[key] ?? 0 });
    }
    return { totalEarnedCents, poolCents, contributions };
}

export type RewardSplitMode = 'proportional' | 'equal' | 'manual_percent' | 'manual_amount';

export interface RewardWinner {
    userId: string;
    /** Interés que pagó en el año (base del modo proporcional). */
    interestPaidCents: number;
    /** Modo manual_percent: su porcentaje del fondo (todos suman 100). */
    percent?: number;
    /** Modo manual_amount: su monto en centavos (todos suman exacto el fondo). */
    amountCents?: number;
}

export class RewardSplitError extends Error { }

/** Reparte el fondo entre los premiados elegidos por el admin. Lanza RewardSplitError si no cuadra. */
export function splitRewardPool(poolCents: number, winners: RewardWinner[], mode: RewardSplitMode): Record<string, number> {
    if (poolCents <= 0) return {};
    if (!winners.length) throw new RewardSplitError('Elige al menos a una persona para premiar');
    const ids = winners.map((w) => w.userId);
    if (new Set(ids).size !== ids.length) throw new RewardSplitError('Una persona no puede repetirse en los premios');

    if (mode === 'equal') {
        return largestRemainder(poolCents, Object.fromEntries(ids.map((id) => [id, 1])));
    }
    if (mode === 'proportional') {
        const weights = Object.fromEntries(winners.map((w) => [w.userId, Math.max(0, w.interestPaidCents)]));
        if (!Object.values(weights).some((v) => v > 0)) {
            throw new RewardSplitError('Ningún premiado pagó interés este año: usa partes iguales o reparto a mano');
        }
        return largestRemainder(poolCents, weights);
    }
    if (mode === 'manual_percent') {
        // Porcentajes con hasta 2 decimales → centésimas de punto, para sumar exacto 100 %.
        const basis = winners.map((w) => [w.userId, Math.round((Number(w.percent) || 0) * 100)] as const);
        if (basis.some(([, b]) => b < 0)) throw new RewardSplitError('Los porcentajes no pueden ser negativos');
        if (basis.reduce((sum, [, b]) => sum + b, 0) !== 10000) throw new RewardSplitError('Los porcentajes deben sumar 100 %');
        return largestRemainder(poolCents, Object.fromEntries(basis));
    }
    const amounts = winners.map((w) => [w.userId, Math.round(Number(w.amountCents) || 0)] as const);
    if (amounts.some(([, a]) => a < 0)) throw new RewardSplitError('Los montos no pueden ser negativos');
    if (amounts.reduce((sum, [, a]) => sum + a, 0) !== poolCents) {
        throw new RewardSplitError('Los montos deben sumar exacto el fondo de premios');
    }
    return Object.fromEntries(amounts.filter(([, a]) => a > 0));
}

export interface PerformanceRow {
    userId: string;
    interestPaidCents: number;
    loanCount: number;
    lentCents: number;
    /** Cuotas de préstamo pagadas tarde / multas pagadas: menos es mejor. */
    lateInstallments: number;
    finesPaidCents: number;
    overdueAtClose: boolean;
    suspended: boolean;
}

/**
 * Ranking que el sistema propone (el admin decide): más interés pagado primero; a igual interés,
 * menos cuotas tarde, menos multas y más préstamos. `warning` señala a quien el admin debería
 * pensar dos veces antes de premiar (no lo bloquea).
 */
export function rankPerformers(rows: PerformanceRow[]): Array<PerformanceRow & { rank: number; warning: string | null }> {
    const sorted = [...rows].sort((a, b) =>
        b.interestPaidCents - a.interestPaidCents
        || a.lateInstallments - b.lateInstallments
        || a.finesPaidCents - b.finesPaidCents
        || b.loanCount - a.loanCount
        || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
    return sorted.map((row, index) => ({
        ...row,
        rank: index + 1,
        warning: row.suspended
            ? 'Está suspendido'
            : row.overdueAtClose ? 'Cierra el año con deuda vencida' : null,
    }));
}
