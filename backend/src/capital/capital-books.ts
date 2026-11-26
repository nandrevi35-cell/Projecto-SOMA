// Saldos de las bolsas de capital (docs/ahorro-extra.md §3.3). Puro y en centavos: los saldos
// no se guardan, se calculan cada vez a partir de hechos ya registrados (pagos, préstamos,
// financiamientos), así que no pueden desincronizarse.
import { CAPITAL_BUCKETS, CapitalBucket, FundingBucket, FundingRow, largestRemainder } from './capital-funding';

export interface ContributionRow {
    userId: string;
    bucket: CapitalBucket;
    /** Aportado neto: base pagada − traspasos salientes (− entregas de retiro, en extra). */
    cents: number;
}

export interface VentureInput {
    kind: 'loan' | 'activity';
    id: string;
    /** Monto prestado o costo de la actividad. */
    principalCents: number;
    fundings: FundingRow[];
    /** Capital y ganancia cobrados hasta hoy (sin multas). Ver ventureReturns. */
    capitalReturnedCents: number;
    interestReturnedCents: number;
}

export interface BucketBalance {
    contributed: number;
    funded: number;
    capitalReturned: number;
    earned: number;
    /** contributed − funded + capitalReturned + earned: efectivo de esta bolsa en caja. */
    free: number;
    /** funded − capitalReturned: lo que aún está prestado/invertido. */
    lent: number;
}

export interface VentureShare {
    userId: string | null;
    bucket: FundingBucket;
    funded: number;
    capitalReturned: number;
    earned: number;
}

export interface VentureBooks {
    kind: 'loan' | 'activity';
    id: string;
    principalCents: number;
    capitalReturnedCents: number;
    interestReturnedCents: number;
    shares: VentureShare[];
}

export interface CapitalBooks {
    members: Record<string, Record<CapitalBucket, BucketBalance>>;
    /** Lo que el Fondo SOMA puso como último recurso y lo que le devolvieron. */
    somaVentures: { funded: number; capitalReturned: number; earned: number; lent: number };
    ventures: VentureBooks[];
}

const emptyBalance = (): BucketBalance => ({ contributed: 0, funded: 0, capitalReturned: 0, earned: 0, free: 0, lent: 0 });

/**
 * Capital y ganancia de un préstamo: lo cobrado de sus cuotas de capital (tope: lo prestado) y
 * de interés. Una actividad recupera PRIMERO el capital (hasta su costo) y lo que pase del
 * costo es ganancia; si vende menos, la diferencia es pérdida de quienes la financiaron.
 */
export function ventureReturns(
    kind: 'loan' | 'activity',
    principalCents: number,
    collected: { capitalCents?: number; interestCents?: number; totalCents?: number },
): { capitalCents: number; interestCents: number } {
    const principal = Math.max(0, principalCents);
    if (kind === 'activity') {
        const total = Math.max(0, collected.totalCents ?? 0);
        return { capitalCents: Math.min(total, principal), interestCents: Math.max(0, total - principal) };
    }
    return {
        capitalCents: Math.min(Math.max(0, collected.capitalCents ?? 0), principal),
        interestCents: Math.max(0, collected.interestCents ?? 0),
    };
}

const fundingKey = (row: { userId: string | null; bucket: FundingBucket }) => `${row.bucket}|${row.userId ?? ''}`;

export function computeCapitalBooks(contributions: ContributionRow[], ventures: VentureInput[]): CapitalBooks {
    const members: CapitalBooks['members'] = {};
    const member = (userId: string) => {
        if (!members[userId]) {
            members[userId] = { fee: emptyBalance(), agasajo: emptyBalance(), extra: emptyBalance() };
        }
        return members[userId];
    };
    const somaVentures = { funded: 0, capitalReturned: 0, earned: 0, lent: 0 };

    for (const row of contributions) member(row.userId)[row.bucket].contributed += row.cents;

    const ventureBooks: VentureBooks[] = [];
    for (const venture of ventures) {
        // Mismo financiador y bolsa en varias filas (no debería pasar por el UNIQUE) se suman.
        const funded: Record<string, number> = {};
        const owners: Record<string, { userId: string | null; bucket: FundingBucket }> = {};
        for (const row of venture.fundings) {
            const key = fundingKey(row);
            funded[key] = (funded[key] ?? 0) + row.cents;
            owners[key] = { userId: row.userId, bucket: row.bucket };
        }
        // Se reparte lo acumulado del préstamo una sola vez (mayor resto), nunca mes a mes.
        const capital = largestRemainder(venture.capitalReturnedCents, funded);
        const interest = largestRemainder(venture.interestReturnedCents, funded);
        const shares: VentureShare[] = [];
        for (const key of Object.keys(funded).sort()) {
            const owner = owners[key];
            const share: VentureShare = {
                userId: owner.userId,
                bucket: owner.bucket,
                funded: funded[key],
                capitalReturned: capital[key] ?? 0,
                earned: interest[key] ?? 0,
            };
            shares.push(share);
            if (owner.bucket === 'soma' || !owner.userId) {
                somaVentures.funded += share.funded;
                somaVentures.capitalReturned += share.capitalReturned;
                somaVentures.earned += share.earned;
                continue;
            }
            const balance = member(owner.userId)[owner.bucket];
            balance.funded += share.funded;
            balance.capitalReturned += share.capitalReturned;
            balance.earned += share.earned;
        }
        ventureBooks.push({
            kind: venture.kind,
            id: venture.id,
            principalCents: venture.principalCents,
            capitalReturnedCents: venture.capitalReturnedCents,
            interestReturnedCents: venture.interestReturnedCents,
            shares,
        });
    }

    for (const buckets of Object.values(members)) {
        for (const bucket of CAPITAL_BUCKETS) {
            const b = buckets[bucket];
            b.free = b.contributed - b.funded + b.capitalReturned + b.earned;
            b.lent = b.funded - b.capitalReturned;
        }
    }
    somaVentures.lent = somaVentures.funded - somaVentures.capitalReturned;
    return { members, somaVentures, ventures: ventureBooks };
}

/** Dinero libre por bolsa, listo para planCapitalFunding. */
export function freeByBucket(books: CapitalBooks): Record<CapitalBucket, Record<string, number>> {
    const free: Record<CapitalBucket, Record<string, number>> = { fee: {}, agasajo: {}, extra: {} };
    for (const [userId, buckets] of Object.entries(books.members)) {
        for (const bucket of CAPITAL_BUCKETS) {
            if (buckets[bucket].free > 0) free[bucket][userId] = buckets[bucket].free;
        }
    }
    return free;
}

/** Bolsas con saldo libre negativo: señal de que se borró dinero que ya estaba prestado. */
export function negativeBuckets(books: CapitalBooks): Array<{ userId: string; bucket: CapitalBucket; free: number }> {
    const out: Array<{ userId: string; bucket: CapitalBucket; free: number }> = [];
    for (const [userId, buckets] of Object.entries(books.members)) {
        for (const bucket of CAPITAL_BUCKETS) {
            if (buckets[bucket].free < 0) out.push({ userId, bucket, free: buckets[bucket].free });
        }
    }
    return out;
}
