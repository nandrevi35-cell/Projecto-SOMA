// Cierre de diciembre con bolsas de capital (docs/ahorro-extra.md §2.6, §2.7 y §2.9). Puro y en
// centavos. Parte de los libros ya calculados (computeCapitalBooks) y decide, por socio y bolsa:
// cuánto capital vuelve, cuánto se perdió en préstamos o actividades que no volvieron (y cuánto
// de eso cubre el Fondo SOMA), cuánto aporta al fondo de premios y cuánto interés queda para las
// normas del grupo. El reparto de ese interés (umbral, bono, suspendidos) sigue siendo el de
// interest-distribution-calculator.ts, que recibe aquí su atribución ya hecha.
import { CapitalBooks } from './capital-books';
import { CAPITAL_BUCKETS, CapitalBucket, FundingBucket, largestRemainder } from './capital-funding';
import { computeRewardPool, EarnedInterest } from './performance-rewards';

export type VentureKey = string;
export const ventureKey = (kind: 'loan' | 'activity', id: string): VentureKey => `${kind}:${id}`;

export interface BucketCloseout {
    /** Lo que el socio puso en la bolsa (neto de traspasos y entregas de retiro). */
    contributed: number;
    /** Interés que ganó la bolsa en el año (préstamos y actividades). */
    earned: number;
    /** Lo que esta bolsa aporta al fondo de premios. */
    rewardContribution: number;
    /** Lo prestado que no volvió al cierre (préstamos impagos, actividades sin cobrar). */
    lost: number;
    /** De lo perdido, lo que cubre el Fondo SOMA por decisión del admin. */
    covered: number;
}

export interface MemberCapitalCloseout {
    userId: string;
    buckets: Record<CapitalBucket, BucketCloseout>;
    /** Capital que vuelve: aportado − perdido + cubierto (cuota y agasajo). */
    feeCapital: number;
    agasajoCapital: number;
    /** Extra completo: aportado + ganado − aporte a premios − perdido + cubierto. */
    extraRefund: number;
    /** Interés de cuota y agasajo, ya sin el aporte a premios: lo que entra a las normas. */
    feeInterest: number;
    agasajoInterest: number;
    rewardContribution: number;
    /**
     * Lo que el socio quedaría debiendo si sus pérdidas superan todo lo que tiene (casi imposible:
     * solo si perdió más que lo aportado y lo ganado). No se entrega ni se cobra; queda a la vista.
     */
    deficit: number;
}

export interface PendingVentureShare {
    userId: string | null;
    bucket: FundingBucket;
    /** Lo que esta parte tiene aún afuera. */
    lent: number;
    covered: number;
}

export interface PendingVenture {
    key: VentureKey;
    kind: 'loan' | 'activity';
    id: string;
    principal: number;
    /** Capital aún afuera, de todos los financiadores (Fondo SOMA incluido). */
    pending: number;
    /** Lo más que puede cubrir el Fondo SOMA: lo afuera de los socios (no el suyo propio). */
    coverable: number;
    covered: number;
    /** Capital + interés cobrados hasta hoy: base para lo que se recupere después del cierre. */
    returned: number;
    shares: PendingVentureShare[];
}

export interface CapitalCloseout {
    totalEarned: number;
    earnedByBucket: Record<FundingBucket, number>;
    rewardPercent: number;
    pool: number;
    poolByBucket: Record<FundingBucket, number>;
    somaEarned: number;
    somaContribution: number;
    members: Record<string, MemberCapitalCloseout>;
    ventures: PendingVenture[];
    totalCovered: number;
    /** Σ dinero libre de todas las bolsas de los socios: Fondo SOMA = efectivo − esto. */
    totalFree: number;
}

const emptyBucket = (): BucketCloseout => ({ contributed: 0, earned: 0, rewardContribution: 0, lost: 0, covered: 0 });
const shareKey = (userId: string | null, bucket: FundingBucket) => `${bucket}|${userId ?? ''}`;

/**
 * `coverage`: centavos que el admin decidió cubrir con el Fondo SOMA por inversión (`loan:id` /
 * `activity:id`). Se recorta a lo que los socios tienen afuera en ella y se reparte entre ellos en
 * proporción a lo que cada uno tiene afuera (mayor resto).
 */
export function computeCapitalCloseout(
    books: CapitalBooks,
    memberIds: string[],
    rewardPercent: number,
    coverage: Record<VentureKey, number> = {},
): CapitalCloseout {
    const members: Record<string, MemberCapitalCloseout> = {};
    const member = (userId: string): MemberCapitalCloseout => {
        if (!members[userId]) {
            members[userId] = {
                userId,
                buckets: { fee: emptyBucket(), agasajo: emptyBucket(), extra: emptyBucket() },
                feeCapital: 0, agasajoCapital: 0, extraRefund: 0, feeInterest: 0, agasajoInterest: 0, rewardContribution: 0, deficit: 0,
            };
        }
        return members[userId];
    };
    for (const id of memberIds) member(id);

    let totalFree = 0;
    const earned: EarnedInterest[] = [];
    const earnedByBucket: Record<FundingBucket, number> = { fee: 0, agasajo: 0, extra: 0, soma: 0 };
    for (const [userId, buckets] of Object.entries(books.members)) {
        for (const bucket of CAPITAL_BUCKETS) {
            const b = member(userId).buckets[bucket];
            b.contributed = buckets[bucket].contributed;
            b.earned = buckets[bucket].earned;
            totalFree += buckets[bucket].free;
            earnedByBucket[bucket] += b.earned;
            if (b.earned > 0) earned.push({ userId, bucket, cents: b.earned });
        }
    }
    const somaEarned = books.somaVentures.earned;
    earnedByBucket.soma = somaEarned;
    if (somaEarned > 0) earned.push({ userId: null, bucket: 'soma', cents: somaEarned });

    const pool = computeRewardPool(earned, rewardPercent);
    const poolByBucket: Record<FundingBucket, number> = { fee: 0, agasajo: 0, extra: 0, soma: 0 };
    let somaContribution = 0;
    for (const c of pool.contributions) {
        poolByBucket[c.bucket] += c.contributionCents;
        if (c.bucket === 'soma' || !c.userId) {
            somaContribution += c.contributionCents;
            continue;
        }
        member(c.userId).buckets[c.bucket].rewardContribution += c.contributionCents;
    }

    const ventures: PendingVenture[] = [];
    let totalCovered = 0;
    for (const venture of books.ventures) {
        const shares = venture.shares
            .map((s) => ({ userId: s.userId, bucket: s.bucket, lent: Math.max(0, s.funded - s.capitalReturned), covered: 0 }))
            .filter((s) => s.lent > 0);
        if (!shares.length) continue;
        const key = ventureKey(venture.kind, venture.id);
        const memberShares = shares.filter((s) => s.bucket !== 'soma' && s.userId);
        const coverable = memberShares.reduce((sum, s) => sum + s.lent, 0);
        const covered = Math.min(coverable, Math.max(0, Math.round(Number(coverage[key]) || 0)));
        const split = largestRemainder(covered, Object.fromEntries(memberShares.map((s) => [shareKey(s.userId, s.bucket), s.lent])));
        for (const s of memberShares) {
            s.covered = split[shareKey(s.userId, s.bucket)] ?? 0;
            const b = member(s.userId!).buckets[s.bucket as CapitalBucket];
            b.lost += s.lent;
            b.covered += s.covered;
        }
        totalCovered += covered;
        ventures.push({
            key, kind: venture.kind, id: venture.id, principal: venture.principalCents,
            pending: shares.reduce((sum, s) => sum + s.lent, 0), coverable, covered,
            returned: venture.capitalReturnedCents + venture.interestReturnedCents, shares,
        });
    }

    for (const m of Object.values(members)) {
        const { fee, agasajo, extra } = m.buckets;
        m.feeCapital = fee.contributed - fee.lost + fee.covered;
        m.agasajoCapital = agasajo.contributed - agasajo.lost + agasajo.covered;
        m.extraRefund = extra.contributed + extra.earned - extra.rewardContribution - extra.lost + extra.covered;
        m.feeInterest = fee.earned - fee.rewardContribution;
        m.agasajoInterest = agasajo.earned - agasajo.rewardContribution;
        m.rewardContribution = fee.rewardContribution + agasajo.rewardContribution + extra.rewardContribution;
        absorbDeficits(m);
    }

    return {
        totalEarned: pool.totalEarnedCents,
        earnedByBucket,
        rewardPercent: Math.min(100, Math.max(0, Number(rewardPercent) || 0)),
        pool: pool.poolCents,
        poolByBucket,
        somaEarned,
        somaContribution,
        members,
        ventures,
        totalCovered,
        totalFree,
    };
}

/**
 * Lo ganado por una bolsa se vuelve a prestar, así que lo que no vuelve puede superar lo que el socio
 * aportó a esa bolsa. Ninguna parte puede quedar negativa (no se "entrega" dinero negativo): lo que
 * falte se descuenta primero de lo que ganó esa misma bolsa (que es lo que se volvió a prestar), y
 * si no alcanza, de sus otras partes. Así cada socio recibe exactamente lo que tiene y el cierre
 * cuadra con la caja. Sin esto, la parte negativa se recortaba a 0 y se entregaba de más (lo
 * encontró la simulación del año 2027).
 */
function absorbDeficits(m: MemberCapitalCloseout): void {
    const take = (field: 'feeCapital' | 'agasajoCapital' | 'extraRefund' | 'feeInterest' | 'agasajoInterest', amount: number) => {
        const used = Math.min(Math.max(0, m[field]), amount);
        m[field] -= used;
        return amount - used;
    };
    let fee = m.feeCapital < 0 ? -m.feeCapital : 0;
    let agasajo = m.agasajoCapital < 0 ? -m.agasajoCapital : 0;
    const extra = m.extraRefund < 0 ? -m.extraRefund : 0;
    if (fee) m.feeCapital = 0;
    if (agasajo) m.agasajoCapital = 0;
    if (extra) m.extraRefund = 0;
    fee = take('feeInterest', fee);
    agasajo = take('agasajoInterest', agasajo);
    let left = fee + agasajo + extra;
    for (const field of ['feeInterest', 'agasajoInterest', 'extraRefund', 'feeCapital', 'agasajoCapital'] as const) {
        if (!left) break;
        left = take(field, left);
    }
    m.deficit = left;
}

/** Lo que quedó afuera de una inversión al aprobar el cierre (se guarda en la foto congelada). */
export interface FrozenVenture {
    key: VentureKey;
    pending: number;
    covered: number;
    returned: number;
    shares: Array<{ userId: string | null; bucket: FundingBucket; lent: number; covered: number }>;
}

/**
 * Lo que se cobra DESPUÉS de aprobar el cierre de una inversión que había quedado afuera
 * (docs/ahorro-extra.md §2.7): cada dólar se reparte como lo que estaba afuera; la parte que
 * cubrió el Fondo SOMA (y la del propio fondo) vuelve al fondo, el resto se le entrega a cada
 * financiador como entrega adicional. `liveReturned` = capital + interés cobrados hoy, por clave.
 */
export function lateRecovery(frozen: FrozenVenture[], liveReturned: Record<VentureKey, number>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const venture of frozen) {
        const recovered = Math.max(0, (liveReturned[venture.key] ?? venture.returned) - venture.returned);
        if (!recovered || venture.pending <= 0) continue;
        const weights: Record<string, number> = {};
        for (const s of venture.shares) {
            if (s.bucket === 'soma' || !s.userId) continue;
            const open = s.lent - s.covered;
            if (open > 0) weights[s.userId] = (weights[s.userId] ?? 0) + open;
        }
        const open = Object.values(weights).reduce((sum, w) => sum + w, 0);
        if (!open) continue;
        const toMembers = Math.round((recovered * open) / venture.pending);
        for (const [userId, cents] of Object.entries(largestRemainder(toMembers, weights))) {
            out[userId] = (out[userId] ?? 0) + cents;
        }
    }
    return out;
}
