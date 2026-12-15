// Vista unificada del cierre del ciclo: junta el reparto de intereses (distribution) con el
// saldo de cada socio (closeout) y decide qué le toca hacer al admin ahora. Puro: sin fetch.
import { roundMoney } from '@/utils/money';

export interface DistributionMember {
    userId: string; fullName: string; status: string; feeContributions: number; agasajoContributions: number;
    feePercentage: number; agasajoPercentage: number; feeInterest: number; agasajoInterest: number;
    attributedInterest: number; personalThreshold: number; interestGenerated: number; interestPending: number;
    ownInterestConsidered: number; ahorro: number; reachesThreshold: boolean; bonus: number; payout: number;
    interestBeforeSuspension: number; suspensionWithheld: number; suspensionRedistribution: number;
}
export interface DistributionScenario {
    policy?: { thresholdPercent: number; bonusPercent: number; suspensionRetentionPercent: number };
    totalInterest: number; feeFund: number; agasajoFund: number; totalFeeContributions: number;
    totalAgasajoContributions: number; bonus: number; calculationMode: 'standard' | 'proportional-fallback' | 'no-contributions';
    suspensionWithheld: number; suspensionRedistributed: number; suspensionUnallocated: number;
    unallocatedInterest: number; distribution: DistributionMember[];
}
export interface DistributionReport {
    year: number; totalMembers: number; totalInterestCollected: number; totalInterestPending: number; asOf?: string;
    current: DistributionScenario; future: DistributionScenario;
}

export interface CycleMember {
    userId: string; fullName: string; status: string;
    feeRefund: number; interestRefund: number; agasajoRefund: number; agasajoEligible: number;
    /** Ahorro de cuota ya usado para pagar egresos no oficiales (ya restado de feeRefund). */
    savingsUsed?: number;
    entitlement: number; paid: number; remaining: number; overpaid: number; outstandingDebt: number;
    paymentStatus: 'none' | 'pending' | 'partial' | 'paid';
    extraRefund?: number; rewardAmount?: number; recoveryAmount?: number;
    capital?: import('./closeoutCapital').MemberCapitalDetail;
}
export interface CycleCloseout {
    status: 'draft' | 'frozen';
    capital?: { pool: number; rewards: { error: string | null }; openWithdrawals: number } | null;
    cashAvailable: number;
    totals: { entitlement: number; paid: number; remaining: number };
    members: CycleMember[];
    payouts: { reversedAt: string | null; notificationStatus: 'queued' | 'sent' | 'failed' | null }[];
}

const EPS = 0.009;
const thresholdOf = (s: DistributionScenario) => s.policy?.thresholdPercent ?? 65;
const retentionOf = (s: DistributionScenario) => s.policy?.suspensionRetentionPercent ?? 50;
const money = (n: number) => `$${n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ── Paso a paso del interés de un socio, en palabras simples ─────────────────────────────

export type InterestOutcome = 'cumple' | 'no-cumple' | 'sin-aportes' | 'proporcional';
export interface InterestStep { title: string; text: string; amount?: number }
export interface InterestStory {
    outcome: InterestOutcome;
    attributed: number;
    payout: number;
    steps: InterestStep[];
}

export function interestOutcome(member: DistributionMember, scenario: DistributionScenario): InterestOutcome {
    if (scenario.calculationMode !== 'standard') return 'proporcional';
    if (member.attributedInterest <= 0 && member.payout <= 0) return 'sin-aportes';
    return member.reachesThreshold ? 'cumple' : 'no-cumple';
}

export function explainInterest(member: DistributionMember, scenario: DistributionScenario): InterestStory {
    const outcome = interestOutcome(member, scenario);
    const steps: InterestStep[] = [];
    steps.push({
        title: 'Lo que le toca por lo que ahorró',
        text: `Sus cuotas pesan ${member.feePercentage.toLocaleString('es-EC', { maximumFractionDigits: 2 })} % del total del grupo y su agasajo ${member.agasajoPercentage.toLocaleString('es-EC', { maximumFractionDigits: 2 })} %. Por eso, del interés del año le corresponden ${money(member.feeInterest)} + ${money(member.agasajoInterest)}.`,
        amount: member.attributedInterest,
    });
    if (outcome === 'sin-aportes') {
        steps.push({ title: 'No participa', text: 'No tiene ahorro registrado en el ciclo, así que no recibe interés.' });
    } else if (outcome === 'proporcional') {
        steps.push({
            title: 'Reparto proporcional',
            text: 'Este año se repartió todo según lo ahorrado, sin aplicar el mínimo, para no quitarle base a nadie.',
            amount: member.interestBeforeSuspension,
        });
    } else {
        steps.push({
            title: `¿Movió el dinero del grupo? (mínimo ${thresholdOf(scenario)} %)`,
            text: member.reachesThreshold
                ? `Sí. Pagó ${money(member.ownInterestConsidered)} de interés en sus préstamos y le bastaba con ${money(member.personalThreshold)}.`
                : `No. Pagó ${money(member.ownInterestConsidered)} de interés en sus préstamos y necesitaba ${money(member.personalThreshold)}.`,
        });
        if (member.reachesThreshold) {
            const extra = roundMoney(member.interestBeforeSuspension - member.attributedInterest);
            steps.push({
                title: 'Conserva lo suyo y recibe extra',
                text: extra > EPS
                    ? `Se queda con sus ${money(member.attributedInterest)} y suma ${money(extra)} que cedieron quienes no llegaron al mínimo.`
                    : `Se queda con sus ${money(member.attributedInterest)}.`,
                amount: member.interestBeforeSuspension,
            });
        } else {
            const ceded = roundMoney(member.attributedInterest - member.interestBeforeSuspension);
            steps.push({
                title: 'Recibe su interés pagado más un bono',
                text: `Recibe los ${money(member.ownInterestConsidered)} que pagó en préstamos más ${money(member.bonus)} de bono.${ceded > EPS ? ` Los ${money(ceded)} restantes pasan a quienes sí cumplieron.` : ''}`,
                amount: member.interestBeforeSuspension,
            });
        }
    }
    if (member.status === 'suspended' && member.suspensionWithheld > EPS) {
        steps.push({
            title: 'Retención por suspensión',
            text: `Por estar suspendido se retiene el ${retentionOf(scenario)} %: ${money(member.suspensionWithheld)} pasan a los socios activos que cumplieron.`,
            amount: member.payout,
        });
    } else if (member.suspensionRedistribution > EPS) {
        steps.push({
            title: 'Parte de lo retenido a suspendidos',
            text: `Recibe ${money(member.suspensionRedistribution)} adicionales de lo retenido a socios suspendidos.`,
            amount: member.payout,
        });
    }
    return { outcome, attributed: member.attributedInterest, payout: member.payout, steps };
}

// ── Flujo del interés del grupo: por aportes vs. al final ─────────────────────────────────

export interface FlowGroup { key: 'cumplen' | 'no-cumplen'; label: string; count: number; attributed: number; payout: number }
export interface InterestFlow {
    fund: number;
    unallocated: number;
    groups: FlowGroup[];
    /** Lo que cedieron quienes reciben menos que su base (y recibieron quienes reciben más). */
    moved: number;
    withheld: number;
    suspendedCount: number;
}

export function interestFlow(scenario: DistributionScenario): InterestFlow {
    const make = (key: FlowGroup['key'], label: string, members: DistributionMember[]): FlowGroup => ({
        key, label, count: members.length,
        attributed: roundMoney(members.reduce((sum, m) => sum + m.attributedInterest, 0)),
        payout: roundMoney(members.reduce((sum, m) => sum + m.payout, 0)),
    });
    const participants = scenario.distribution.filter(m => m.attributedInterest > EPS || m.payout > EPS);
    const moved = roundMoney(participants.reduce((sum, m) => sum + Math.max(0, m.attributedInterest - m.payout), 0));
    return {
        fund: scenario.totalInterest,
        unallocated: scenario.unallocatedInterest,
        groups: [
            make('cumplen', 'Cumplen el mínimo', participants.filter(m => m.reachesThreshold)),
            make('no-cumplen', 'No cumplen', participants.filter(m => !m.reachesThreshold)),
        ],
        moved,
        withheld: scenario.suspensionWithheld,
        suspendedCount: scenario.distribution.filter(m => m.status === 'suspended').length,
    };
}

// ── Lista unificada de socios ────────────────────────────────────────────────────────────

export interface MemberLedger extends CycleMember {
    outcome: InterestOutcome | null;
    story: InterestStory | null;
    /** El interés aprobado ya no coincide con el reparto en vivo (cobros posteriores a la aprobación). */
    interestDrift: number;
}

export function buildMemberLedgers(closeout: CycleCloseout, scenario: DistributionScenario | null): MemberLedger[] {
    const byId = new Map((scenario?.distribution ?? []).map(m => [m.userId, m]));
    return closeout.members.map(member => {
        const live = byId.get(member.userId);
        const story = live && scenario ? explainInterest(live, scenario) : null;
        return {
            ...member,
            outcome: story?.outcome ?? null,
            story,
            interestDrift: live ? roundMoney(live.payout - member.interestRefund) : 0,
        };
    });
}

export type LedgerFilter = 'all' | 'pending' | 'delivered' | 'debt' | 'no-cumple' | 'suspended';

export function ledgerMatches(member: MemberLedger, filter: LedgerFilter): boolean {
    switch (filter) {
        case 'pending': return member.remaining > EPS;
        case 'delivered': return member.paymentStatus === 'paid';
        case 'debt': return member.outstandingDebt > EPS;
        case 'no-cumple': return member.outcome === 'no-cumple';
        case 'suspended': return member.status === 'suspended';
        default: return true;
    }
}

export function filterLedgers(members: MemberLedger[], filter: LedgerFilter, search: string): MemberLedger[] {
    const needle = search.trim().toLocaleLowerCase('es');
    const collator = new Intl.Collator('es', { sensitivity: 'base' });
    return members
        .filter(m => ledgerMatches(m, filter))
        .filter(m => !needle || m.fullName.toLocaleLowerCase('es').includes(needle))
        .sort((a, b) => collator.compare(a.fullName, b.fullName));
}

// ── En qué etapa está el cierre y qué toca ahora ─────────────────────────────────────────

export type CycleView = 'interest' | 'capital' | 'rewards' | 'members' | 'approval' | 'deliveries';
export type NextAction = 'save-agasajo' | 'members' | 'rewards' | 'approve' | 'deliver' | 'deliveries' | null;
export interface NextStep {
    stage: 'review' | 'approve' | 'deliver' | 'done';
    title: string;
    detail: string;
    action: NextAction;
    actionLabel?: string;
    tone: 'info' | 'action' | 'warning' | 'done';
}

export function cycleNextStep(closeout: CycleCloseout, opts: { year: number; configChanged: boolean; freezeAllowed: boolean }): NextStep {
    const shortfall = roundMoney(Math.max(0, closeout.totals.remaining - closeout.cashAvailable));
    const pendingMembers = closeout.members.filter(m => m.remaining > EPS).length;
    if (closeout.status === 'draft') {
        if (opts.configChanged) return {
            stage: 'review', tone: 'warning', action: 'save-agasajo', actionLabel: 'Guardar criterio',
            title: 'Tienes cambios de agasajo sin guardar',
            detail: 'Guárdalos para que los saldos de cada socio los reflejen.',
        };
        // 2027+: sin elegir premiados (habiendo fondo) o con retiros abiertos no se puede aprobar.
        if (closeout.capital?.rewards.error && closeout.capital.pool > EPS) return {
            stage: 'review', tone: 'warning', action: 'rewards', actionLabel: 'Ir a premios',
            title: 'Falta decidir los premios',
            detail: `${closeout.capital.rewards.error}: el fondo de premios es de ${money(closeout.capital.pool)}.`,
        };
        if (closeout.capital && closeout.capital.openWithdrawals > 0 && opts.freezeAllowed) return {
            stage: 'review', tone: 'warning', action: null,
            title: 'Hay retiros de ahorro extra sin cerrar',
            detail: 'Entrégalos o ciérralos en la pestaña Capital antes de aprobar el cierre.',
        };
        if (!opts.freezeAllowed) return {
            stage: 'review', tone: 'info', action: 'members', actionLabel: 'Revisar saldos',
            title: 'Etapa de revisión',
            detail: `Los números cambian con cada cobro. Revisa el reparto y los saldos con calma; podrás aprobar desde el 1 de diciembre de ${opts.year}.`,
        };
        return {
            stage: 'approve', tone: shortfall > EPS ? 'warning' : 'action', action: 'approve', actionLabel: 'Ir a aprobar',
            title: 'Ya puedes aprobar el cierre',
            detail: shortfall > EPS
                ? `Ojo: hoy faltan ${money(shortfall)} en caja para cubrir todas las devoluciones. Aprobar no mueve dinero.`
                : `Al aprobar se fijan los ${money(closeout.totals.entitlement)} a devolver. No mueve dinero todavía.`,
        };
    }
    const failed = closeout.payouts.filter(p => !p.reversedAt && p.notificationStatus === 'failed').length;
    // Fondo del cierre (docs/fondo-del-cierre.md): se descuenta lo que deben y se transfiere el resto.
    if (pendingMembers > 0) return {
        stage: 'deliver', tone: 'action', action: 'deliveries', actionLabel: 'Ir al fondo de cada socio',
        title: `Faltan ${pendingMembers} ${pendingMembers === 1 ? 'socio' : 'socios'} por recibir su dinero`,
        detail: `Quedan ${money(closeout.totals.remaining)} en sus fondos: descuenta lo que deben y transfiere el resto${failed ? `; ${failed} ${failed === 1 ? 'aviso falló' : 'avisos fallaron'}` : ''}.`,
    };
    if (failed) return {
        stage: 'done', tone: 'warning', action: 'deliveries', actionLabel: 'Ver avisos',
        title: `Todo entregado, pero ${failed} ${failed === 1 ? 'aviso no llegó' : 'avisos no llegaron'}`,
        detail: 'Reintenta el envío por WhatsApp desde el historial de entregas.',
    };
    return {
        stage: 'done', tone: 'done', action: null,
        title: 'Cierre liquidado',
        detail: `Se entregaron ${money(closeout.totals.paid)} a todos los socios.`,
    };
}

/** Siguiente socio a quien entregar: el de mayor saldo pendiente sin deuda, si no, cualquiera pendiente. */
export function nextMemberToPay(members: CycleMember[]): CycleMember | null {
    const pending = members.filter(m => m.remaining > EPS).sort((a, b) => b.remaining - a.remaining);
    return pending.find(m => m.outstandingDebt <= EPS) ?? pending[0] ?? null;
}
