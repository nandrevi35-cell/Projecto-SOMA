import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { TimeService } from '../time/time.service';
import { fromCents, toCents } from '../common/money';
import { formatFullName, greetingNameSql } from '../common/member-name';
import { auditActorId } from '../common/audit-actor';
import { loadGroupCash, rowsOf, sumIfTableExists } from '../capital/group-cash';
import { CapitalBooksService } from '../capital/capital-books.service';
import { capitalTargetsFromConfig, usesCapitalBooks } from '../capital/capital-funding';
import { ChargesReportsService } from '../charges/charges-reports.service';
import { CashStatementService } from '../charges/cash-statement.service';
import { FAILED_MONTH_TYPES, failedMonths, type FailureCharge } from '../charges/failed-months';
import type { InterestParticipant } from '../charges/interest-distribution-calculator';
import { calculateDaysOverdue, ecuadorYMD } from '../notifications/fine-utils';
import { loanPeriods } from '../loans/loans.service';
import { maxRequestTerm } from '../loans/loan-requests.service';
import { annualPolicy, type AnnualPolicy } from '../groups/annual-policy';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import { buildLoanOfferMessage } from './loan-suggestion-message';
import {
    computeSuggestions,
    LAST_LOAN_MONTH,
    nextOffer,
    paceFromLoans,
    paceFromPreviousCycle,
    projectCash,
    type CashMonth,
    type LoanOption,
    type MemberSuggestion,
    type Pace,
    type SuggestionMemberInput,
    type SuggestionResult,
} from './loan-suggestions';

export interface LoanSuggestionsConfig {
    enabled: boolean;
    /** En prueba, el WhatsApp le llega solo a la administración. */
    test: boolean;
    since: string | null;
}

export function loanSuggestionsConfig(modulesConfig: unknown): LoanSuggestionsConfig {
    const raw = ((modulesConfig as { loanSuggestions?: unknown } | null)?.loanSuggestions ?? {}) as Record<string, unknown>;
    return {
        enabled: raw.enabled === true,
        test: raw.test !== false,
        since: typeof raw.since === 'string' && !Number.isNaN(Date.parse(raw.since)) ? raw.since : null,
    };
}

export interface GroupRow {
    id: string;
    name: string;
    slug: string | null;
    cycle_year: number;
    capital_books: boolean | null;
    modules_config: Record<string, unknown> | null;
    annual_rules: Partial<AnnualPolicy> | null;
}

interface ChargeRow extends FailureCharge {
    user_id: string;
    paid_amount: string | number | null;
    fine_amount: string | number | null;
}

const COLLECTED_TYPES = new Set(['fee', 'agasajo', 'loan_capital', 'loan_interest', 'loan_payment', 'extra_activity']);
const DUE_TYPES = new Set(['fee', 'agasajo', 'loan_capital', 'loan_interest', 'loan_payment']);
const OVERDUE_EXEMPT = new Set(['extra_savings']);

/** Base todavía por cobrar de un cargo (sin multas), en centavos. */
const pendingBase = (c: ChargeRow) => Math.max(0, toCents(c.amount) - (toCents(c.paid_amount ?? 0) - toCents(c.fine_amount ?? 0)));

/** Mes del ciclo (0 = enero) de un período 'YYYY-MM'. */
const monthOf = (period: string, cycleYear: number) => (Number(period.slice(0, 4)) - cycleYear) * 12 + Number(period.slice(5, 7)) - 1;

export interface GroupProjection {
    group: GroupRow;
    available: boolean;
    reason: string | null;
    now: Date;
    monthIndex: number;
    ratePercent: number;
    pace: Pace | null;
    result: SuggestionResult | null;
    cash: CashMonth[];
    collectionRate: number;
}

/**
 * Sugerencias de préstamo para llegar al umbral del cierre (docs/sugerencias-de-prestamo.md).
 * Solo lee: reúne los datos del grupo y los pasa al cálculo puro `loan-suggestions.ts`. Usa el
 * reloj del negocio (TimeService) para los paneles; el aviso por WhatsApp le pasa el reloj real.
 */
@Injectable()
export class LoanSuggestionsService {
    constructor(
        private readonly db: DatabaseService,
        private readonly time: TimeService,
        private readonly reports: ChargesReportsService,
        private readonly capital: CapitalBooksService,
        private readonly cashStatement: CashStatementService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    async findGroup(groupIdOrSlug: string): Promise<GroupRow> {
        const res = await this.db.query(
            `SELECT id, name, slug, cycle_year, capital_books, modules_config, annual_rules
               FROM savings_groups WHERE id::text = $1 OR slug = $1`, [groupIdOrSlug]);
        const [group] = rowsOf<GroupRow>(res);
        if (!group) throw new NotFoundException('Grupo no encontrado');
        return group;
    }

    // ── Vistas ────────────────────────────────────────────────────────────────────────────

    /** Panel de la administración: todos los socios, la caja proyectada y lo sugerido. */
    async getGroupView(groupIdOrSlug: string, askedThisRound: Set<string> = new Set()) {
        const group = await this.findGroup(groupIdOrSlug);
        const projection = await this.project(group, this.time.now());
        const next = projection.result ? nextOffer(projection.result, askedThisRound) : null;
        return {
            nextUserId: next?.userId ?? null,
            groupId: group.id,
            cycleYear: Number(group.cycle_year),
            config: loanSuggestionsConfig(group.modules_config),
            ...this.summary(projection),
            members: (projection.result?.members ?? []).map((m) => this.memberView(m, projection)),
            cash: projection.cash.map((m) => ({
                monthIndex: m.monthIndex,
                kind: m.kind,
                base: m.baseCents == null ? null : fromCents(m.baseCents),
                withSuggestions: m.withSuggestionsCents == null ? null : fromCents(m.withSuggestionsCents),
            })),
        };
    }

    /** Panel del socio: solo sus números (nunca la caja ni a los demás). */
    async getMemberView(userId: string, groupIdOrSlug: string) {
        const group = await this.findGroup(groupIdOrSlug);
        const isMember = await this.db.query('SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2', [group.id, userId]);
        if (!isMember.rows.length) throw new NotFoundException('No perteneces a este grupo');
        const projection = await this.project(group, this.time.now());
        const own = projection.result?.members.find((m) => m.userId === userId);
        return {
            available: projection.available && !!own,
            thresholdPercent: projection.result?.thresholdPercent ?? annualPolicy(group.annual_rules).thresholdPercent,
            interestRate: projection.ratePercent,
            member: own ? this.memberView(own, projection) : null,
        };
    }

    private summary(p: GroupProjection) {
        const members = p.result?.members ?? [];
        const short = members.filter((m) => !m.reaches);
        return {
            available: p.available,
            reason: p.reason,
            monthIndex: p.monthIndex,
            interestRate: p.ratePercent,
            thresholdPercent: p.result?.thresholdPercent ?? null,
            marginPercent: p.result?.marginPercent ?? null,
            collectionRate: p.collectionRate,
            pace: p.pace ? { amount: fromCents(p.pace.amountCents), termMonths: p.pace.termMonths, source: p.pace.source } : null,
            totals: {
                members: members.length,
                short: short.length,
                suggested: members.filter((m) => m.suggested).length,
                excluded: short.filter((m) => m.excluded).length,
                noCash: members.filter((m) => m.noCash).length,
                suggestedAmount: fromCents(p.result?.suggestedTotalCents ?? 0),
                lendableNow: fromCents(p.result?.lendableNowCents ?? 0),
                atRisk: fromCents(short.reduce((sum, m) => sum + Math.max(0, toCents((m.payoutIfReach ?? 0) - (m.payoutIfNot ?? 0))), 0)),
            },
        };
    }

    private memberView(m: MemberSuggestion, p: GroupProjection) {
        const option = (o: LoanOption) => ({
            amount: fromCents(o.amountCents),
            termMonths: o.termMonths,
            interest: fromCents(o.interestCents),
            monthly: fromCents(o.monthlyCents),
            reachesGoal: o.reachesGoal,
        });
        return {
            userId: m.userId,
            fullName: m.fullName,
            firstName: m.firstName,
            status: m.status,
            attributed: fromCents(m.attributedCents),
            ownPaid: fromCents(m.ownPaidCents),
            ownPending: fromCents(m.ownPendingCents),
            goal: fromCents(m.goalCents),
            gap: fromCents(m.gapCents),
            reaches: m.reaches,
            excluded: m.excluded,
            suggested: m.suggested,
            noCash: m.noCash,
            rank: m.rank,
            options: m.options.map(option),
            payoutIfReach: m.payoutIfReach,
            payoutIfNot: m.payoutIfNot,
            monthIndex: p.monthIndex,
        };
    }

    // ── Proyección ────────────────────────────────────────────────────────────────────────

    async project(group: GroupRow, now: Date): Promise<GroupProjection> {
        const cycleYear = Number(group.cycle_year);
        const today = ecuadorYMD(now);
        const monthIndex = Math.max(-1, Math.min(12, (today.y - cycleYear) * 12 + today.m));
        const loansConfig = (group.modules_config?.loans ?? {}) as { enabled?: boolean; interestRate?: unknown; maxAmount?: unknown };
        const ratePercent = Number(loansConfig.interestRate) || 0;
        const empty = (reason: string): GroupProjection => ({
            group, available: false, reason, now, monthIndex, ratePercent, pace: null, result: null, cash: [], collectionRate: 1,
        });
        if (!usesCapitalBooks(group.capital_books)) return empty('Las sugerencias funcionan en los grupos con bolsas de capital (2027 en adelante).');
        if (!loansConfig.enabled) return empty('Los préstamos no están habilitados en este grupo.');

        const policy = annualPolicy(group.annual_rules);
        const [distribution, inputs, excluded, membersRes, chargesRes, loansRes, pendingLoanRes, requestsRes, cash] = await Promise.all([
            this.reports.getInterestDistribution(group.id, cycleYear),
            this.capital.loadBookInputs(this.db, group.id),
            this.capital.usersWithOpenWithdrawal(this.db, group.id),
            this.db.query(
                `SELECT gm.user_id, COALESCE(gm.status, 'active') AS status, COALESCE(u.is_soma, false) AS is_soma, (to_jsonb(u) ->> 'account_owner_id') IS NOT NULL AS is_extra_account,
                        u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name, ${greetingNameSql('u')} AS greeting_name
                   FROM group_members gm JOIN users u ON u.id = gm.user_id
                  WHERE gm.group_id = $1`, [group.id]),
            this.db.query(
                `SELECT user_id, type, period, amount, paid_amount, fine_amount, status, due_date, paid_at, notes, interest_waived
                   FROM charges WHERE group_id = $1 AND period LIKE $2`, [group.id, `${cycleYear}-%`]),
            this.db.query(
                `SELECT user_id, amount::text AS amount, term_months, to_char(created_at, 'YYYY-MM') AS period
                   FROM loans WHERE group_id = $1`, [group.id]),
            this.db.query(
                `SELECT loan_id,
                        COALESCE(SUM(GREATEST(0, amount - (COALESCE(paid_amount, 0) - COALESCE(fine_amount, 0)))) FILTER (WHERE type = 'loan_capital'), 0)::text AS capital,
                        COALESCE(SUM(GREATEST(0, amount - (COALESCE(paid_amount, 0) - COALESCE(fine_amount, 0)))) FILTER (WHERE type = 'loan_interest' AND NOT COALESCE(interest_waived, false)), 0)::text AS interest
                   FROM charges
                  WHERE group_id = $1 AND loan_id IS NOT NULL AND status IN ('pending', 'partial')
                  GROUP BY loan_id`, [group.id]),
            this.db.query(`SELECT user_id, amount::text AS amount FROM loan_requests WHERE group_id = $1 AND status = 'pending'`, [group.id]),
            loadGroupCash(this.db, group.id),
        ]);

        const charges = rowsOf<ChargeRow>(chargesRes);
        const byUser = new Map<string, ChargeRow[]>();
        for (const c of charges) byUser.set(c.user_id, [...(byUser.get(c.user_id) ?? []), c]);

        // Ritmo de préstamos: este ciclo; en enero (sin meses completos), el ciclo anterior.
        const cycleLoans = rowsOf<{ user_id: string; amount: string; term_months: number; period: string }>(loansRes)
            .map((l) => ({ userId: l.user_id, monthIndex: monthOf(l.period, cycleYear), amountCents: toCents(l.amount), termMonths: Number(l.term_months) || 1 }))
            .filter((l) => l.monthIndex >= -1 && l.monthIndex <= 11);
        const lentThisMonthCents = cycleLoans.filter((l) => l.monthIndex === monthIndex).reduce((s, l) => s + l.amountCents, 0);
        let pace: Pace = { amountCents: 0, termMonths: 1, lentThisMonthCents, source: 'none' };
        const fromCycle = paceFromLoans(cycleLoans, monthIndex);
        if (fromCycle) pace = { ...fromCycle, lentThisMonthCents, source: 'cycle' };
        else {
            const previous = await this.previousCyclePace(group, rowsOf(membersRes).length);
            if (previous) pace = { ...previous, lentThisMonthCents, source: 'previous_cycle' };
        }

        // Socios: elegibilidad y su fila del reparto del cierre (interés propio pagado y por pagar).
        const participants = new Map<string, InterestParticipant>(
            (distribution.future?.distribution ?? []).map((row: InterestParticipant) => [row.userId, {
                userId: row.userId, fullName: row.fullName, status: row.status,
                feeContributions: row.feeContributions, agasajoContributions: row.agasajoContributions,
                interestGenerated: row.interestGenerated, interestPending: row.interestPending, ahorro: row.ahorro,
            }]),
        );
        const pendingRequests = rowsOf<{ user_id: string; amount: string }>(requestsRes);
        const withRequest = new Set(pendingRequests.map((r) => r.user_id));
        const candidates = loanPeriods(now, 12);
        const lentBy = new Map<string, number>();
        for (const l of cycleLoans) lentBy.set(l.userId, (lentBy.get(l.userId) ?? 0) + l.amountCents);

        const members: SuggestionMemberInput[] = [];
        for (const row of rowsOf<{ user_id: string; status: string; is_soma: boolean; is_extra_account?: boolean; greeting_name?: string | null; first_name: string | null; middle_name: string | null; last_name: string | null; second_last_name: string | null }>(membersRes)) {
            const participant = participants.get(row.user_id);
            // SOMA y las cuentas adicionales (docs/cuenta-adicional.md) no reciben propuestas: el
            // préstamo de una cuenta adicional lo pide su dueño al administrador.
            if (row.is_soma || row.is_extra_account || !participant) continue;
            const own = byUser.get(row.user_id) ?? [];
            const taken = own.filter((c) => ['loan_capital', 'loan_interest', 'loan_payment'].includes(c.type)).map((c) => c.period);
            members.push({
                userId: row.user_id,
                fullName: formatFullName(row),
                firstName: (row.greeting_name || row.first_name || '').trim() || 'socio',
                status: row.status,
                overdue: own.some((c) => ['pending', 'partial'].includes(c.status) && !OVERDUE_EXEMPT.has(c.type)
                    && pendingBase(c) > 0 && calculateDaysOverdue(new Date(c.due_date), now) > 0),
                failedMonths: failedMonths(own.filter((c) => (FAILED_MONTH_TYPES as readonly string[]).includes(c.type)), now).length,
                pendingRequest: withRequest.has(row.user_id),
                hasActiveLoan: own.some((c) => ['loan_capital', 'loan_interest', 'loan_payment'].includes(c.type)
                    && ['pending', 'partial'].includes(c.status) && pendingBase(c) > 0),
                maxTerm: maxRequestTerm(candidates, cycleYear, taken),
                lentThisCycleCents: lentBy.get(row.user_id) ?? 0,
                participant,
            });
        }

        const pendingByLoan: Record<string, { capitalCents: number; interestCents: number }> = {};
        for (const r of rowsOf<{ loan_id: string; capital: string; interest: string }>(pendingLoanRes)) {
            pendingByLoan[r.loan_id] = { capitalCents: toCents(r.capital), interestCents: toCents(r.interest) };
        }
        const requestedCents = pendingRequests.reduce((s, r) => s + toCents(r.amount), 0);
        const lendableNowCents = Math.max(0, toCents(cash.cash) - requestedCents);

        const result = computeSuggestions({
            monthIndex,
            ratePercent,
            maxAmountCents: Math.max(0, toCents(Number(loansConfig.maxAmount) || 0)),
            policy,
            rewardPercent: Number(distribution.capitalBooks?.rewardPercent ?? policy.rewardPercent ?? 0),
            contributions: inputs.contributions,
            ventures: inputs.ventures,
            pendingByLoan,
            targets: capitalTargetsFromConfig(group.modules_config),
            excludedFromExtra: excluded,
            pace,
            lendableNowCents,
            members,
        });

        // Caja proyectada (gráfico de la administración).
        const collectionRate = this.collectionRate(charges, now);
        const pendingByMonthCents = new Array<number>(12).fill(0);
        let overdueCents = 0;
        for (const c of charges) {
            if (!COLLECTED_TYPES.has(c.type) || !['pending', 'partial'].includes(c.status)) continue;
            const m = monthOf(c.period, cycleYear);
            if (m < 0 || m > 11) continue;
            if (m <= monthIndex) overdueCents += pendingBase(c);
            else pendingByMonthCents[m] += pendingBase(c);
        }
        const [statement, withdrawalsCents] = await Promise.all([
            monthIndex > 0 ? this.cashStatement.getYear(group.id, cycleYear).catch(() => null) : Promise.resolve(null),
            this.approvedWithdrawalsCents(group.id),
        ]);
        const pastClosingsCents = Array.from({ length: 12 }, (_, m) => {
            const month = statement?.months?.[m];
            return month && m < monthIndex ? toCents(month.closing) : null;
        });
        const cashMonths = monthIndex > 11 ? [] : projectCash({
            monthIndex,
            nowCashCents: toCents(cash.cash),
            pastClosingsCents,
            pendingByMonthCents,
            overdueCents,
            collectionRate,
            extraPaceCents: this.extraPace(charges, monthIndex, cycleYear),
            withdrawalsCents,
            ratePercent,
            pace,
            suggestions: result.suggestions.map((s) => s.option),
        });

        return { group, available: true, reason: null, now, monthIndex, ratePercent, pace, result, cash: cashMonths, collectionRate };
    }

    /** Fracción cobrada de lo que ya venció en el ciclo (base sin multas), entre 0.5 y 1. */
    private collectionRate(charges: ChargeRow[], now: Date): number {
        let due = 0;
        let paid = 0;
        for (const c of charges) {
            if (!DUE_TYPES.has(c.type) || !(toCents(c.amount) > 0)) continue;
            if (calculateDaysOverdue(new Date(c.due_date), now) <= 0) continue;
            due += toCents(c.amount);
            paid += Math.min(toCents(c.amount), toCents(c.amount) - pendingBase(c));
        }
        if (due <= 0) return 1;
        return Math.min(1, Math.max(0.5, Math.round((paid / due) * 1000) / 1000));
    }

    /** Depósitos de ahorro extra por mes: promedio de los últimos 3 meses completos. */
    private extraPace(charges: ChargeRow[], monthIndex: number, cycleYear: number): number {
        const last = Math.min(monthIndex - 1, LAST_LOAN_MONTH);
        if (last < 0) return 0;
        const first = Math.max(0, last - 2);
        const total = charges
            .filter((c) => c.type === 'extra_savings')
            .filter((c) => { const m = monthOf(c.period, cycleYear); return m >= first && m <= last; })
            .reduce((s, c) => s + Math.max(0, toCents(c.paid_amount ?? 0) - toCents(c.fine_amount ?? 0)), 0);
        return Math.round(total / (last - first + 1));
    }

    private async approvedWithdrawalsCents(groupId: string): Promise<number> {
        const total = await sumIfTableExists(this.db,
            `SELECT COALESCE(SUM(w.approved_amount - COALESCE(d.delivered, 0)), 0) AS total
               FROM extra_savings_withdrawals w
               LEFT JOIN (SELECT withdrawal_id, SUM(amount) AS delivered FROM extra_savings_withdrawal_deliveries GROUP BY 1) d
                      ON d.withdrawal_id = w.id
              WHERE w.group_id = $1 AND w.status = 'approved'`, [groupId], 'total');
        return Math.max(0, toCents(total));
    }

    /** Ritmo del ciclo anterior: el grupo del año anterior que comparte más socios. */
    private async previousCyclePace(group: GroupRow, currentMembers: number) {
        const prev = await this.db.query(
            `SELECT g.id, COUNT(*)::int AS shared,
                    (SELECT COUNT(*)::int FROM group_members x WHERE x.group_id = g.id) AS members
               FROM savings_groups g JOIN group_members gm ON gm.group_id = g.id
              WHERE g.cycle_year = $2 AND gm.user_id IN (SELECT user_id FROM group_members WHERE group_id = $1)
              GROUP BY g.id ORDER BY shared DESC LIMIT 1`,
            [group.id, Number(group.cycle_year) - 1]);
        const [row] = rowsOf<{ id: string; members: number }>(prev);
        if (!row) return null;
        const loans = await this.db.query(
            `SELECT amount::text AS amount, term_months FROM loans
              WHERE group_id = $1 AND to_char(created_at, 'YYYY-MM') <= $2`,
            [row.id, `${Number(group.cycle_year) - 1}-11`]);
        return paceFromPreviousCycle(
            rowsOf<{ amount: string; term_months: number }>(loans).map((l) => ({ amountCents: toCents(l.amount), termMonths: Number(l.term_months) || 1 })),
            row.members,
            currentMembers,
        );
    }

    // ── Configuración (tarjeta «Sugerencias de préstamo») ─────────────────────────────────

    async getConfig(groupIdOrSlug: string) {
        const group = await this.findGroup(groupIdOrSlug);
        const policy = annualPolicy(group.annual_rules);
        return {
            ...loanSuggestionsConfig(group.modules_config),
            capitalBooks: usesCapitalBooks(group.capital_books),
            adminPhoneConfigured: !!(await adminTarget(this.adminChannel)),
            // Ejemplo con cifras ilustrativas: el texto real sale con los números de cada socio.
            preview: buildLoanOfferMessage({
                firstName: 'Ana', groupName: group.name, attributed: 30, goal: Math.ceil(30 * policy.thresholdPercent) / 100, own: 5,
                gap: Math.ceil(30 * policy.thresholdPercent) / 100 - 5, thresholdPercent: policy.thresholdPercent,
                options: [
                    { amount: 150, termMonths: 2, interest: 15, monthly: 82.5, reachesGoal: true },
                    { amount: 300, termMonths: 1, interest: 15, monthly: 315, reachesGoal: true },
                ],
                payoutIfReach: 31, payoutIfNot: 10, expiresAt: new Date(Date.now() + 24 * 3600_000),
            }),
        };
    }

    async setConfig(groupIdOrSlug: string, input: { enabled: boolean; test: boolean }, actor?: string) {
        const group = await this.findGroup(groupIdOrSlug);
        if (input.enabled && !usesCapitalBooks(group.capital_books)) {
            throw new BadRequestException('Las sugerencias de préstamo funcionan en los grupos con bolsas de capital.');
        }
        const current = loanSuggestionsConfig(group.modules_config);
        const changed = input.enabled !== current.enabled || input.test !== current.test;
        const since = input.enabled ? (changed || !current.since ? new Date().toISOString() : current.since) : current.since;
        const value = { enabled: input.enabled, test: input.test, since };
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            await client.query(
                `UPDATE savings_groups SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{loanSuggestions}', $2::jsonb) WHERE id = $1`,
                [group.id, JSON.stringify(value)]);
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        return { success: true, ...value };
    }
}
