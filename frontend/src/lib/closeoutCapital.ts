// Cierre de diciembre con bolsas de capital (grupos 2027+, docs/ahorro-extra.md §2.6–§2.9).
// Puro: arma lo que pintan las pantallas a partir de lo que calcula el backend (no repite el
// reparto: los premios y la cobertura se guardan y el servidor devuelve los montos).
import { roundMoney } from '@/utils/money';
import { BRAND, BUCKET_STYLE } from './capitalBooks';

export type RewardMode = 'proportional' | 'equal' | 'manual_percent' | 'manual_amount';

export interface CloseoutBucketDetail { contributed: number; earned: number; rewardContribution: number; lost: number; covered: number }
export interface MemberCapitalDetail {
    buckets: Record<'fee' | 'agasajo' | 'extra', CloseoutBucketDetail>;
    rewardContribution: number;
    interestPaid: number;
    rewardReason?: string | null;
}

export interface CloseoutCapital {
    rewardPercent: number;
    totalEarned: number;
    earnedByBucket: Record<'fee' | 'agasajo' | 'extra' | 'soma', number>;
    pool: number;
    poolByBucket: Record<'fee' | 'agasajo' | 'extra' | 'soma', number>;
    somaEarned: number;
    somaContribution: number;
    rewards: { mode: RewardMode | null; winners: Array<{ userId: string; percent?: number; amount?: number }>; error: string | null; prizes: Record<string, number> };
    ranking: Array<{ userId: string; fullName: string; rank: number; interestPaid: number; loanCount: number; lent: number; lateInstallments: number; finesPaid: number; warning: string | null; prize: number }>;
    ventures: Array<{ key: string; kind: 'loan' | 'activity'; id: string; title: string; principal: number; pending: number; coverable: number; covered: number; byBucket: Record<'fee' | 'agasajo' | 'extra' | 'soma', number>; financiers: number }>;
    fund: { before: number; covered: number; after: number };
    openWithdrawals: number;
    lateRecovery: number;
}

export interface CapitalReceiptMember {
    feeRefund: number;
    interestRefund: number;
    agasajoRefund: number;
    agasajoEligible: number;
    extraRefund?: number;
    rewardAmount?: number;
    recoveryAmount?: number;
    capital?: MemberCapitalDetail;
}

const EPS = 0.004;
const r = roundMoney;

// ── El interés del año: de las bolsas a sus destinos ──────────────────────────────────────

export interface FlowLane { key: 'pool' | 'rules' | 'extra' | 'soma'; title: string; text: string; amount: number; color: string }

export function interestLanes(capital: CloseoutCapital, policy: { thresholdPercent: number; bonusPercent: number }): FlowLane[] {
    const e = capital.earnedByBucket;
    const p = capital.poolByBucket;
    const lanes: FlowLane[] = [
        {
            key: 'pool', title: `Fondo de premios (${capital.rewardPercent} %)`, amount: capital.pool, color: BRAND.gold,
            text: `Cada bolsa pone el ${capital.rewardPercent} % de lo que ganó. Lo repartes en Premios.`,
        },
        {
            key: 'rules', title: 'Cuota y agasajo', amount: r(e.fee + e.agasajo - p.fee - p.agasajo), color: BUCKET_STYLE.fee.color,
            text: `Pasan por las normas del grupo: umbral del ${policy.thresholdPercent} %, bono del ${policy.bonusPercent} % y retención a suspendidos.`,
        },
        {
            key: 'extra', title: 'Ahorro extra', amount: r(e.extra - p.extra), color: BUCKET_STYLE.extra.color,
            text: 'Se entrega completo a cada dueño, sin la regla del umbral.',
        },
        {
            key: 'soma', title: 'Fondo SOMA', amount: r(capital.somaEarned - capital.somaContribution), color: BUCKET_STYLE.soma.color,
            text: 'Lo que ganó como financiador de último recurso. Se queda en el fondo.',
        },
    ];
    return lanes.filter((lane) => lane.key !== 'pool' || capital.rewardPercent > 0);
}

/** Cintas del diagrama: de cada bolsa (arriba) a su destino (abajo), en px de un ancho dado. */
export interface Ribbon { from: [number, number]; to: [number, number]; color: string; key: string }
export interface FlowGeometry {
    top: Array<{ key: string; x: number; w: number; color: string; label: string; amount: number }>;
    bottom: Array<{ key: string; x: number; w: number; color: string; amount: number }>;
    ribbons: Ribbon[];
}

export function interestFlowGeometry(capital: CloseoutCapital, width: number, gap = 8): FlowGeometry {
    const total = capital.totalEarned;
    const buckets = (['fee', 'agasajo', 'extra', 'soma'] as const).filter((b) => capital.earnedByBucket[b] > EPS);
    const empty = { top: [], bottom: [], ribbons: [] };
    if (total <= EPS || !buckets.length) return empty;
    // Destinos en el orden de las bolsas (cuota y agasajo, extra, premios, Fondo SOMA): así las
    // cintas no se cruzan.
    const order = ['rules', 'extra', 'pool', 'soma'];
    const lanes = interestLanes(capital, { thresholdPercent: 0, bonusPercent: 0 })
        .filter((l) => l.amount > EPS)
        .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    const scale = (width - gap * Math.max(0, lanes.length - 1)) / total;
    const topScale = width / total;
    const top: FlowGeometry['top'] = [];
    let x = 0;
    for (const b of buckets) {
        const w = capital.earnedByBucket[b] * topScale;
        top.push({ key: b, x, w, color: BUCKET_STYLE[b].color, label: BUCKET_STYLE[b].short, amount: capital.earnedByBucket[b] });
        x += w;
    }
    const bottom: FlowGeometry['bottom'] = [];
    x = 0;
    for (const lane of lanes) {
        const w = lane.amount * scale;
        bottom.push({ key: lane.key, x, w, color: lane.color, amount: lane.amount });
        x += w + gap;
    }
    const destOf = (b: string) => (b === 'fee' || b === 'agasajo' ? 'rules' : b);
    const cursor: Record<string, number> = Object.fromEntries(bottom.map((d) => [d.key, d.x]));
    const ribbons: Ribbon[] = [];
    // Primero la parte que se queda (al destino de la bolsa), después el aporte a premios.
    for (const t of top) {
        const kept = (capital.earnedByBucket[t.key as 'fee'] - capital.poolByBucket[t.key as 'fee']);
        const keptTop = kept * topScale;
        const dest = destOf(t.key);
        if (kept > EPS && cursor[dest] !== undefined) {
            const w = kept * scale;
            ribbons.push({ key: `${t.key}-keep`, from: [t.x, t.x + keptTop], to: [cursor[dest], cursor[dest] + w], color: t.color });
            cursor[dest] += w;
        }
    }
    for (const t of top) {
        const pool = capital.poolByBucket[t.key as 'fee'];
        if (pool <= EPS || cursor.pool === undefined) continue;
        const kept = (capital.earnedByBucket[t.key as 'fee'] - pool) * topScale;
        const w = pool * scale;
        ribbons.push({ key: `${t.key}-pool`, from: [t.x + kept, t.x + t.w], to: [cursor.pool, cursor.pool + w], color: BRAND.gold });
        cursor.pool += w;
    }
    return { top, bottom, ribbons };
}

// ── Recibo de un socio: de dónde sale cada dólar ──────────────────────────────────────────

export interface ReceiptStep { key: string; label: string; delta: number; from: number; to: number; color: string; note?: string }

export function capitalReceipt(member: CapitalReceiptMember, policy: { thresholdPercent: number }): { steps: ReceiptStep[]; total: number } {
    const c = member.capital;
    if (!c) return { steps: [], total: 0 };
    const { fee, agasajo, extra } = c.buckets;
    const raw: Array<Omit<ReceiptStep, 'from' | 'to'>> = [];
    const add = (key: string, label: string, delta: number, color: string, note?: string) => {
        if (Math.abs(delta) > EPS) raw.push({ key, label, delta: r(delta), color, note });
    };
    const lostNote = (b: CloseoutBucketDetail) => {
        const parts = [b.lost > EPS && `−${money(b.lost)} de lo prestado que no volvió`, b.covered > EPS && `+${money(b.covered)} que cubrió el Fondo SOMA`].filter(Boolean);
        return parts.length ? `Incluye ${parts.join(' y ')}.` : undefined;
    };
    add('fee', 'Cuotas que aportó', fee.contributed, BUCKET_STYLE.fee.color);
    add('fee-lost', 'Préstamo o actividad que no volvió', -fee.lost, BUCKET_STYLE.fee.color, 'Su parte de lo que no se cobró.');
    add('fee-covered', 'Cubierto por el Fondo SOMA', fee.covered, BRAND.ink);
    add('agasajo', 'Agasajo devuelto', member.agasajoRefund, BUCKET_STYLE.agasajo.color, lostNote(agasajo));
    add('extra', 'Ahorro extra, completo', extra.contributed - extra.lost + extra.covered, BUCKET_STYLE.extra.color, lostNote(extra));
    const earned = fee.earned + agasajo.earned + extra.earned;
    const earnedParts = ([['Cuota', fee.earned], ['agasajo', agasajo.earned], ['extra', extra.earned]] as const)
        .filter(([, v]) => v > EPS).map(([k, v]) => `${k} ${money(v)}`).join(' · ');
    add('earned', 'Interés que ganaron sus bolsas', earned, BRAND.gold, earnedParts ? earnedParts.charAt(0).toUpperCase() + earnedParts.slice(1) : undefined);
    add('pool', 'Aporte al fondo de premios', -c.rewardContribution, BRAND.gold);
    const ownInterest = fee.earned - fee.rewardContribution + agasajo.earned - agasajo.rewardContribution;
    const rules = r(member.interestRefund - ownInterest);
    add('rules', rules > 0
        ? `Normas del grupo: parte del sobrante`
        : `Normas del grupo: no llegó al ${policy.thresholdPercent} %`, rules, BRAND.gold,
    rules > 0
        ? `Pagó ${money(c.interestPaid)} de interés por sus préstamos. Recibe además parte de lo que no alcanzaron otros.`
        : `Sus préstamos generaron ${money(c.interestPaid)} de interés: menos del ${policy.thresholdPercent} % de lo que le tocaba. Recibe eso más el bono.`);
    add('reward', 'Premio por buen desempeño', member.rewardAmount ?? 0, BRAND.goldText, c.rewardReason ?? undefined);
    add('recovery', 'Cobrado después del cierre', member.recoveryAmount ?? 0, BRAND.forest, 'De un préstamo o actividad que había quedado pendiente.');

    let running = 0;
    const steps = raw.map((step) => {
        const from = running;
        running = r(running + step.delta);
        return { ...step, from, to: running };
    });
    return { steps, total: running };
}

/** Posición de cada barra del recibo, en % del mayor saldo alcanzado. */
export function receiptBars(steps: ReceiptStep[], minWidthPct = 2) {
    const max = Math.max(EPS, ...steps.map((s) => Math.max(s.from, s.to)));
    return steps.map((s) => ({
        key: s.key,
        left: (Math.min(s.from, s.to) / max) * 100,
        width: Math.max((Math.abs(s.delta) / max) * 100, minWidthPct),
    }));
}

// ── Premios ───────────────────────────────────────────────────────────────────────────────

export const REWARD_MODE_LABEL: Record<RewardMode, string> = {
    proportional: 'Proporcional',
    equal: 'Iguales',
    manual_percent: 'A mano (%)',
    manual_amount: 'A mano ($)',
};

export const REWARD_MODE_HINT: Record<RewardMode, string> = {
    proportional: 'Cada premiado recibe según el interés que pagó: quien más generó, más recibe.',
    equal: 'Todos los premiados reciben lo mismo.',
    manual_percent: 'Pon el porcentaje de cada premiado; deben sumar 100 %.',
    manual_amount: 'Pon el monto de cada premiado; deben sumar exacto el fondo.',
};

/** Cuerpo exacto de PUT .../rewards (DTO estricto: solo los campos del modo). */
export function rewardsPayload(mode: RewardMode, winners: string[], manual: Record<string, string | number>) {
    return {
        mode,
        winners: winners.map((userId) => {
            const value = Number(String(manual[userId] ?? '').replace(',', '.'));
            if (mode === 'manual_percent') return { userId, percent: Number.isFinite(value) ? value : 0 };
            if (mode === 'manual_amount') return { userId, amount: Number.isFinite(value) ? r(value) : 0 };
            return { userId };
        }),
    };
}

/** Suma de lo escrito a mano, para avisar antes de guardar. */
export function manualCheck(mode: RewardMode, winners: string[], manual: Record<string, string | number>, pool: number): { ok: boolean; text: string } {
    if (mode !== 'manual_percent' && mode !== 'manual_amount') return { ok: true, text: '' };
    const sum = r(winners.reduce((total, id) => total + (Number(String(manual[id] ?? '').replace(',', '.')) || 0), 0));
    if (mode === 'manual_percent') {
        return Math.abs(sum - 100) < 0.005
            ? { ok: true, text: 'Suma 100 % · todo el fondo repartido' }
            : { ok: false, text: `Suman ${sum} %: deben ser 100 %` };
    }
    return Math.abs(sum - pool) < 0.005
        ? { ok: true, text: `Suma ${money(pool)} · todo el fondo repartido` }
        : { ok: false, text: `Suman ${money(sum)}: deben ser ${money(pool)}` };
}

// ── Cobertura de lo que no volvió ─────────────────────────────────────────────────────────

/** Cuerpo exacto de PUT .../coverage. */
export function coveragePayload(coverage: Record<string, number>) {
    return { coverage: Object.entries(coverage).map(([key, amount]) => ({ key, amount: r(Math.max(0, amount)) })) };
}

export const money = (n: number): string => {
    const v = r(Number(n) || 0);
    return `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
