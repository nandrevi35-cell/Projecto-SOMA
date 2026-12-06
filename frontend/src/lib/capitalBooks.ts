// Bolsas de capital (docs/ahorro-extra.md): tipos de las respuestas del backend y los cálculos
// puros de las pantallas 2027 (dona de la caja, columnas por bolsa, barras por socio, vasija del
// socio, línea de tiempo, retiro partido). Los montos ya vienen calculados por el backend; aquí
// solo se convierten en geometría y textos — no se re-deriva ningún reparto de dinero.
import { roundMoney } from '@/utils/money';

export type CapitalBucket = 'fee' | 'agasajo' | 'extra';
export type FundingBucket = CapitalBucket | 'soma';

export interface BucketMoney {
    contributed: number;
    funded: number;
    capitalReturned: number;
    earned: number;
    free: number;
    lent: number;
}

export interface GroupBooks {
    enabled: true;
    cycleYear: number;
    targets: { extraPercent: number; agasajoPercent: number };
    cash: number;
    /** El cierre del ciclo ya se aprobó: caja y Fondo SOMA se muestran como antes de las entregas. */
    cycleClosed?: boolean;
    somaFund: { free: number; lent: number; earned: number };
    totals: Record<CapitalBucket, BucketMoney>;
    members: Array<{ userId: string; name: string; status: string | null; openWithdrawal: boolean; buckets: Record<CapitalBucket, BucketMoney> }>;
    ventures: Array<{ kind: 'loan' | 'activity'; id: string; date: string | null; title: string; principal: number; capitalReturned: number; earned: number; byBucket: Record<FundingBucket, number> }>;
    warnings: Array<{ userId: string; name: string; bucket: CapitalBucket; free: number }>;
}

export type GroupBooksResponse = GroupBooks | { enabled: false; cycleYear: number };

export interface FundingPreview {
    enabled: boolean;
    amount: number;
    byBucket: Record<FundingBucket, number> | null;
    percents?: Record<FundingBucket, number>;
    rows: Array<{ userId: string | null; name: string; bucket: FundingBucket; bucketLabel: string; amount: number }>;
}

export interface VentureFundings {
    funded: boolean;
    principal?: number;
    capitalReturned?: number;
    earned?: number;
    shares: Array<{ userId: string | null; name: string; bucket: FundingBucket; bucketLabel: string; funded: number; percent: number; capitalReturned: number; earned: number }>;
}

export interface MemberVenture {
    kind: 'loan' | 'activity';
    date: string | null;
    title: string;
    principal: number;
    myFunded: number;
    myPercent: number;
    myCapitalReturned: number;
    myEarned: number;
    finished: boolean;
}

export interface MemberWithdrawal {
    id: string;
    requestedAmount: number;
    approvedAmount: number | null;
    status: 'pending' | 'approved' | 'delivered' | 'rejected' | 'cancelled';
    reason: string | null;
    decisionNote: string | null;
    createdAt: string;
    delivered: number;
    remaining: number | null;
    nextCutDate: string;
    deliveries?: Array<{ amount: number; deliveredAt: string }>;
}

export interface MemberCapital {
    groupId: string;
    enabled: boolean;
    config?: { minDeposit: number; lastDepositMonth: number; depositsOpen: boolean; nextCutDate: string };
    canRequestWithdrawal?: boolean;
    books?: { enabled: true; buckets: Record<CapitalBucket, BucketMoney>; ventures: MemberVenture[] } | { enabled: false };
    deposits?: Array<{ id: string; amount: number; date: string }>;
    withdrawals?: MemberWithdrawal[];
}

export interface AdminWithdrawal {
    id: string;
    user_id: string;
    name: string;
    requested_amount: number;
    approved_amount: number | null;
    status: MemberWithdrawal['status'];
    reason: string | null;
    decision_note: string | null;
    created_at: string;
    delivered: number;
    remaining: number | null;
    freeNow: number;
    nextCutDate: string;
    deliveries: Array<{ id: string; amount: number; delivered_at: string; method: string; reference: string | null }>;
}

// ── Paleta (marca: verde bosque y dorado de la vasija) ────────────────────────

export const BRAND = {
    forest: '#1E4D2B',
    deep: '#10301B',
    gold: '#C9A24A',
    goldText: '#7A5B12',
    goldSoft: '#F5ECD3',
    paper: '#F6F5F0',
    ink: '#13251A',
    muted: '#4B5A50',
    line: '#E4E1D6',
} as const;

export const BUCKET_STYLE: Record<FundingBucket, { label: string; short: string; color: string; light: string; soft: string; text: string }> = {
    fee: { label: 'Cuota', short: 'Cuota', color: '#2E7D4F', light: '#5DBB85', soft: '#D3E8DA', text: '#174A2D' },
    agasajo: { label: 'Agasajo', short: 'Agasajo', color: '#9A6FC0', light: '#C7A6E3', soft: '#E8DDF2', text: '#4A2C6B' },
    extra: { label: 'Ahorro extra', short: 'Extra', color: '#2F5FA8', light: '#6E9BE0', soft: '#D6E1F2', text: '#1B3B6E' },
    soma: { label: 'Fondo SOMA', short: 'Fondo SOMA', color: '#8A8F86', light: '#C9C3B2', soft: '#EFEDE6', text: '#3F433D' },
};

export const BUCKET_ORDER: CapitalBucket[] = ['extra', 'fee', 'agasajo'];

export const money = (n: number): string => {
    const v = roundMoney(Number(n) || 0);
    const sign = v < 0 ? '−' : '';
    return `${sign}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const moneyShort = (n: number): string => {
    const v = roundMoney(Number(n) || 0);
    return Number.isInteger(v) ? `$${v.toLocaleString('en-US')}` : money(v);
};

// ── Geometría ─────────────────────────────────────────────────────────────────

/** Segmentos de una dona (stroke-dasharray/offset) en proporción a `value`. */
export function ringSegments<K extends string>(parts: Array<{ key: K; value: number }>, radius: number, gapPx = 0) {
    const circumference = 2 * Math.PI * radius;
    const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
    let acc = 0;
    return parts.map((p) => {
        const len = total > 0 ? (Math.max(0, p.value) / total) * circumference : 0;
        const seg = { key: p.key, value: p.value, dash: `${Math.max(0, len - (len > gapPx ? gapPx : 0)).toFixed(2)} ${circumference.toFixed(2)}`, offset: (-acc).toFixed(2), share: total > 0 ? p.value / total : 0 };
        acc += len;
        return seg;
    });
}

/**
 * Columnas por bolsa: abajo lo propio (libre sin la ganancia), en medio la ganancia, arriba lo
 * que está afuera. Alturas en px escaladas a la columna más alta.
 */
export function bucketColumns(totals: Record<CapitalBucket, BucketMoney>, maxPx: number, order: CapitalBucket[] = ['fee', 'agasajo', 'extra']) {
    const max = Math.max(1, ...order.map((b) => totals[b].free + totals[b].lent));
    return order.map((bucket) => {
        const t = totals[bucket];
        const own = Math.max(0, roundMoney(t.free - t.earned));
        const earned = Math.max(0, Math.min(t.earned, t.free));
        const lent = Math.max(0, t.lent);
        const scale = maxPx / max;
        return { bucket, total: roundMoney(t.free + t.lent), own, earned, lent, ownPx: Math.round(own * scale), earnedPx: Math.round(earned * scale), lentPx: Math.round(lent * scale) };
    });
}

/** Barra por socio: largo relativo al socio con más dinero y la parte que está en caja. */
/** «Andrade Vélez - Nixon Josué» → apellidos y nombres, para mostrarlos en dos líneas. */
export function splitFullName(name: string): { surnames: string; givenNames: string } {
    const [surnames, ...rest] = name.split(' - ');
    return rest.length ? { surnames: surnames.trim(), givenNames: rest.join(' - ').trim() } : { surnames: name.trim(), givenNames: '' };
}

export function memberBars(members: GroupBooks['members']) {
    const rows = members.map((m) => {
        const free = sumBuckets(m.buckets, 'free');
        const lent = sumBuckets(m.buckets, 'lent');
        const earned = sumBuckets(m.buckets, 'earned');
        const total = roundMoney(free + lent);
        // De qué está hecho su dinero en el grupo: cuota, agasajo y extra (libre + prestado).
        const segments = (['fee', 'agasajo', 'extra'] as CapitalBucket[]).map((bucket) => {
            const amount = roundMoney(Math.max(0, (m.buckets[bucket]?.free ?? 0) + (m.buckets[bucket]?.lent ?? 0)));
            return { bucket, amount, pct: total > 0 ? (amount / total) * 100 : 0 };
        });
        return { userId: m.userId, name: m.name, ...splitFullName(m.name), status: m.status, openWithdrawal: m.openWithdrawal, free, lent, earned, total, segments };
    });
    const max = Math.max(1, ...rows.map((r) => r.total));
    return rows
        .map((r) => ({ ...r, widthPct: r.total > 0 ? Math.max(4, (r.total / max) * 100) : 0, freePct: r.total > 0 ? (r.free / r.total) * 100 : 0 }))
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'es'));
}

export function sumBuckets(buckets: Record<CapitalBucket, BucketMoney>, field: keyof BucketMoney): number {
    return roundMoney((['fee', 'agasajo', 'extra'] as CapitalBucket[]).reduce((s, b) => s + (buckets[b]?.[field] ?? 0), 0));
}

/**
 * Vasija del socio: alto de cada capa (lo libre de cada bolsa) dentro de `capacityPx`, de abajo
 * hacia arriba en el orden cuota → agasajo → extra; lo prestado deja la vasija sin llenar.
 */
export function jarLayers(buckets: Record<CapitalBucket, BucketMoney>, capacityPx: number) {
    const total = sumBuckets(buckets, 'free') + sumBuckets(buckets, 'lent');
    const order: CapitalBucket[] = ['fee', 'agasajo', 'extra'];
    let y = 0;
    const layers = order.map((bucket) => {
        const h = total > 0 ? (Math.max(0, buckets[bucket].free) / total) * capacityPx : 0;
        const layer = { bucket, fromBottom: y, height: h };
        y += h;
        return layer;
    });
    return { layers, fillPct: total > 0 ? (y / capacityPx) * 100 : 0, total };
}

/** Lo que se entrega en el próximo corte y lo que queda en espera de un retiro abierto. */
export function withdrawalSplit(w: { approvedAmount: number | null; requestedAmount: number; delivered: number }, freeNow: number) {
    const target = w.approvedAmount ?? w.requestedAmount;
    const remaining = Math.max(0, roundMoney(target - w.delivered));
    const now = Math.min(remaining, Math.max(0, roundMoney(freeNow)));
    const waiting = roundMoney(remaining - now);
    return { remaining, now, waiting, nowPct: remaining > 0 ? (now / remaining) * 100 : 0 };
}

export interface StoryEntry {
    key: string;
    when: string;
    what: string;
    amount: string;
    tone: 'in' | 'out' | 'gain' | 'pending';
    sort: number;
}

const shortDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' }) : '—';

/**
 * "Así trabajó tu dinero": depósitos, salidas a préstamos/actividades y lo que volvió, en
 * orden. Sin nombres de deudores (el backend ya no los manda al socio).
 */
export function memberStory(
    ventures: MemberVenture[],
    deposits: Array<{ id: string; amount: number; date: string }>,
    withdrawals: MemberWithdrawal[] = [],
): StoryEntry[] {
    const entries: StoryEntry[] = [];
    withdrawals.forEach((w) => (w.deliveries ?? []).forEach((d, i) => {
        entries.push({ key: `del-${w.id}-${i}`, when: shortDate(d.deliveredAt), what: 'Te entregamos parte de tu ahorro extra', amount: `−${money(d.amount)}`, tone: 'out', sort: new Date(d.deliveredAt).getTime() });
    }));
    for (const d of deposits) {
        entries.push({ key: `dep-${d.id}`, when: shortDate(d.date), what: 'Depositaste ahorro extra', amount: `+${money(d.amount)}`, tone: 'in', sort: new Date(d.date).getTime() });
    }
    ventures.forEach((v, i) => {
        const t = v.date ? new Date(v.date).getTime() : 0;
        const what = v.kind === 'activity' ? `Salió a la actividad «${v.title}»` : `Salió a un préstamo de ${moneyShort(v.principal)}`;
        entries.push({ key: `out-${i}`, when: shortDate(v.date), what: `${what} (pusiste el ${Math.round(v.myPercent)} %)`, amount: money(v.myFunded), tone: 'out', sort: t });
        if (v.myCapitalReturned > 0 || v.myEarned > 0) {
            const back = v.finished
                ? (v.myEarned > 0 ? 'Volvió completo y con ganancia' : 'Volvió completo')
                : `Van volviendo ${money(v.myCapitalReturned)} de ${money(v.myFunded)}`;
            entries.push({ key: `back-${i}`, when: v.finished ? 'Cobrado' : 'En curso', what: back, amount: v.myEarned > 0 ? `+${money(v.myEarned)}` : money(v.myCapitalReturned), tone: v.myEarned > 0 ? 'gain' : 'in', sort: t + 1 });
        } else {
            entries.push({ key: `wait-${i}`, when: 'En curso', what: 'Vuelve con sus cuotas, con interés', amount: money(v.myFunded), tone: 'pending', sort: t + 1 });
        }
    });
    return entries.sort((a, b) => a.sort - b.sort);
}
