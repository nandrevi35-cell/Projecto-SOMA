// Financiamiento de préstamos y actividades con las bolsas de capital (docs/ahorro-extra.md §2.2).
// Todo en centavos enteros y puro: lo usa CapitalBooksService dentro de la transacción que crea
// el préstamo/la actividad, y la vista previa del panel.

export type CapitalBucket = 'fee' | 'agasajo' | 'extra';
export type FundingBucket = CapitalBucket | 'soma';

export const CAPITAL_BUCKETS: CapitalBucket[] = ['fee', 'agasajo', 'extra'];

/** Grupos desde este ciclo llevan bolsas de capital; los anteriores cierran como siempre. */
export const CAPITAL_BOOKS_FROM_YEAR = 2027;

/**
 * ¿El grupo usa bolsas de capital? Desde la migración 1789020000000 es una opción del grupo
 * (`savings_groups.capital_books`), no el año: CAPITAL_BOOKS_FROM_YEAR solo da el valor inicial
 * de los grupos que ya existían y de los que se insertan a mano sin indicarlo.
 */
export const usesCapitalBooks = (capitalBooks: boolean | null | undefined): boolean => capitalBooks === true;

export interface CapitalTargets {
    /** % del monto que se busca financiar con ahorro extra (resto: el grupo). */
    extraPercent: number;
    /** % de la parte del grupo que se busca financiar con agasajo (resto: cuota). */
    agasajoPercent: number;
}

export const DEFAULT_CAPITAL_TARGETS: CapitalTargets = { extraPercent: 25, agasajoPercent: 50 };

/** Dinero libre por bolsa: userId → centavos. Los negativos cuentan como 0. */
export type FreeByBucket = Record<CapitalBucket, Record<string, number>>;

export interface FundingRow {
    userId: string | null; // null = Fondo SOMA
    bucket: FundingBucket;
    cents: number;
}

export interface FundingPlan {
    rows: FundingRow[];
    byBucket: Record<FundingBucket, number>;
}

/**
 * Reparte `totalCents` entre `weights` en proporción, con mayor resto: las partes suman
 * exacto el total, el centavo sobrante va a los restos más grandes y, a igual resto, por
 * clave ascendente (determinista). Pesos ≤ 0 no reciben nada. Si ningún peso es positivo,
 * devuelve todo vacío (el llamador decide qué hacer con el total).
 */
export function largestRemainder(totalCents: number, weights: Record<string, number>): Record<string, number> {
    const keys = Object.keys(weights).filter((k) => weights[k] > 0).sort();
    const out: Record<string, number> = {};
    const totalWeight = keys.reduce((sum, k) => sum + weights[k], 0);
    if (totalCents <= 0 || totalWeight <= 0) return out;
    let used = 0;
    const remainders: Array<[number, string]> = [];
    for (const key of keys) {
        const numerator = totalCents * weights[key];
        const share = Math.floor(numerator / totalWeight);
        out[key] = share;
        used += share;
        remainders.push([numerator - share * totalWeight, key]);
    }
    remainders.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
    for (let i = 0; i < totalCents - used; i++) out[remainders[i % remainders.length][1]] += 1;
    for (const key of Object.keys(out)) if (out[key] === 0) delete out[key];
    return out;
}

const positiveTotal = (pool: Record<string, number>): number =>
    Object.values(pool).reduce((sum, cents) => sum + Math.max(0, cents), 0);

const percentOf = (cents: number, percent: number): number => {
    const p = Math.min(100, Math.max(0, Number(percent) || 0));
    return Math.round((cents * p) / 100);
};

/**
 * Cómo se financia un monto con el dinero libre de las bolsas (§2.2):
 * 1. Extra pone min(meta extra, extra libre).
 * 2. La parte del grupo busca la meta de agasajo; la cuota completa; si la cuota no alcanza,
 *    el agasajo completa con lo que le quede.
 * 3. Si cuota + agasajo no alcanzan, el extra pone más que su meta, hasta donde tenga.
 * 4. Lo que aún falte lo pone el Fondo SOMA.
 * Dentro de cada bolsa, cada socio pone en proporción a lo que tiene libre.
 * `excludedFromExtra`: socios con un retiro de ahorro extra en espera (su extra no financia).
 */
export function planCapitalFunding(
    amountCents: number,
    free: FreeByBucket,
    targets: CapitalTargets = DEFAULT_CAPITAL_TARGETS,
    excludedFromExtra: Iterable<string> = [],
): FundingPlan {
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
        return { rows: [], byBucket: { fee: 0, agasajo: 0, extra: 0, soma: 0 } };
    }
    const excluded = new Set(excludedFromExtra);
    const pools: FreeByBucket = {
        fee: { ...free.fee },
        agasajo: { ...free.agasajo },
        extra: Object.fromEntries(Object.entries(free.extra).filter(([userId]) => !excluded.has(userId))),
    };
    const available = {
        fee: positiveTotal(pools.fee),
        agasajo: positiveTotal(pools.agasajo),
        extra: positiveTotal(pools.extra),
    };

    let extra = Math.min(percentOf(amountCents, targets.extraPercent), available.extra);
    const group = amountCents - extra;
    let agasajo = Math.min(percentOf(group, targets.agasajoPercent), available.agasajo);
    const fee = Math.min(group - agasajo, available.fee);
    agasajo = Math.min(group - fee, available.agasajo);
    extra += Math.min(amountCents - extra - agasajo - fee, available.extra - extra);
    const soma = amountCents - extra - agasajo - fee;

    const rows: FundingRow[] = [];
    const byBucket: Record<FundingBucket, number> = { fee, agasajo, extra, soma };
    for (const bucket of CAPITAL_BUCKETS) {
        const weights = Object.fromEntries(Object.entries(pools[bucket]).map(([u, c]) => [u, Math.max(0, c)]));
        const shares = largestRemainder(byBucket[bucket], weights);
        for (const userId of Object.keys(shares).sort()) rows.push({ userId, bucket, cents: shares[userId] });
    }
    if (soma > 0) rows.push({ userId: null, bucket: 'soma', cents: soma });
    return { rows, byBucket };
}

/** Lee las metas de `modules_config.extraSavings` con sus valores por defecto. */
export function capitalTargetsFromConfig(config: unknown): CapitalTargets {
    const extraSavings = (config as { extraSavings?: Record<string, unknown> } | null)?.extraSavings ?? {};
    const read = (value: unknown, fallback: number) => {
        const n = Number(value);
        return Number.isFinite(n) && n >= 0 && n <= 100 ? n : fallback;
    };
    return {
        extraPercent: read(extraSavings.targetExtraPercent, DEFAULT_CAPITAL_TARGETS.extraPercent),
        agasajoPercent: read(extraSavings.targetAgasajoPercent, DEFAULT_CAPITAL_TARGETS.agasajoPercent),
    };
}
