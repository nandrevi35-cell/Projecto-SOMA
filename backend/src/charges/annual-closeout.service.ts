import { roundMoney, toCents } from '../common/money';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DatabaseService } from '../database.service';
import type { PoolClient } from 'pg';
import { createHash } from 'node:crypto';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { ChargesReportsService } from './charges-reports.service';
import { buildAnnualCloseoutCorrectionMessage, buildAnnualCloseoutMessage, closeoutInterestLines } from './annual-closeout-message';
import { describeCloseoutInterest } from './annual-closeout-interest';
import {
  CloseoutMember,
  closeoutBalance,
  closeoutEntitlementCents,
  MemberCapitalDetail,
  splitCloseoutPayment,
} from './annual-closeout-calculator';
import { CapitalBooksService } from '../capital/capital-books.service';
import { usesCapitalBooks } from '../capital/capital-funding';
import { BucketCloseout, FrozenVenture, lateRecovery } from '../capital/closeout-capital';
import { loadGroupCash } from '../capital/group-cash';
import { adminFeeAdvancesByUser, adminFeePayoutsReady } from '../capital/admin-fee-advances';
import { ChargesService } from './charges.service';
import { fundPayable, FUND_PAYABLE_EXCLUDED, planFundDebit, type FundCharge } from './closeout-fund';
import { fullNameSql } from '../common/member-name';
import { liquiditySavingsUsedByUser } from '../capital/liquidity-savings-used';
import {
  rankPerformers,
  RewardSplitError,
  RewardSplitMode,
  splitRewardPool,
} from '../capital/performance-rewards';
import { greetingFields, loadNoticeRecipients, noticeRecipientsFor, readerForPhone } from '../messaging/recipients';
import { buildCloseoutFundDebitMessage, buildSavingsPaymentMemberMessage } from './savings-payment-message';

type AgasajoMode = 'none' | 'all' | 'selected';
export type RewardsConfig = {
  mode: RewardSplitMode;
  winners: Array<{ userId: string; percent?: number; amount?: number }>;
};
const REWARD_MODES: RewardSplitMode[] = ['proportional', 'equal', 'manual_percent', 'manual_amount'];

/** Cierre 2027+ con bolsas (docs/ahorro-extra.md §2.6–§2.9), en dólares salvo `frozenVentures`. */
export interface CloseoutCapitalSummary {
  rewardPercent: number;
  totalEarned: number;
  earnedByBucket: Record<string, number>;
  pool: number;
  poolByBucket: Record<string, number>;
  somaEarned: number;
  somaContribution: number;
  rewards: {
    mode: RewardSplitMode | null;
    winners: RewardsConfig['winners'];
    error: string | null;
    prizes: Record<string, number>;
  };
  ranking: Array<{
    userId: string;
    fullName: string;
    rank: number;
    interestPaid: number;
    loanCount: number;
    lent: number;
    lateInstallments: number;
    finesPaid: number;
    warning: string | null;
    prize: number;
  }>;
  ventures: Array<{
    key: string;
    kind: 'loan' | 'activity';
    id: string;
    title: string;
    principal: number;
    pending: number;
    coverable: number;
    covered: number;
    byBucket: Record<string, number>;
    financiers: number;
  }>;
  fund: { before: number; covered: number; after: number };
  openWithdrawals: number;
  /** Centavos: base para lo que se cobre después de aprobar (§2.7). */
  frozenVentures: FrozenVenture[];
  lateRecovery: number;
}

type PayoutMethod = 'cash' | 'transfer' | 'other' | 'fund';
type SettingRow = {
  status: 'draft' | 'frozen';
  agasajo_mode: AgasajoMode;
  snapshot: {
    version?: number;
    groupName?: string;
    members: CloseoutMember[];
    capital?: CloseoutCapitalSummary;
  } | null;
  frozen_at: Date | null;
  rewards?: RewardsConfig | null;
  loss_coverage?: Record<string, number> | null;
};
type PayoutRow = {
  id: string;
  user_id: string;
  first_name: string | null;
  middle_name: string | null;
  second_name: string | null;
  second_last_name: string | null;
  amount: string;
  fee_amount: string;
  interest_amount: string;
  agasajo_amount: string;
  extra_amount?: string;
  reward_amount?: string;
  recovery_amount?: string;
  paid_at: Date;
  method: PayoutMethod;
  reference: string;
  reversed_at: Date | null;
  reversal_reason: string | null;
  proof_id?: string | null;
  notification_status?: 'queued' | 'sent' | 'failed' | null;
  notification_error?: string | null;
  notification_sent_at?: Date | null;
  notification_message?: string | null;
  notification_attempts?: number | null;
  correction_status?: string | null;
  correction_error?: string | null;
  voucher_id?: string | null;
  beneficiary_user_id?: string | null;
  beneficiary_name?: string | null;
  fund_items?: Array<{ type: string; period: string; amount: number }> | null;
};
const cents = (value: number) => toCents(value);
const money = (value: number) => roundMoney(value);
const dollars = (value: number) => value / 100;
const bucketDollars = (b: BucketCloseout) => ({
  contributed: dollars(b.contributed),
  earned: dollars(b.earned),
  rewardContribution: dollars(b.rewardContribution),
  lost: dollars(b.lost),
  covered: dollars(b.covered),
});
const REWARD_REASON: Record<RewardSplitMode, string> = {
  proportional: 'Repartido según el interés que pagó cada premiado',
  equal: 'Repartido en partes iguales entre los premiados',
  manual_percent: 'Porcentaje elegido por la administración',
  manual_amount: 'Monto elegido por la administración',
};

@Injectable()
export class AnnualCloseoutService {
  private readonly logger = new Logger(AnnualCloseoutService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly reports: ChargesReportsService,
    @Optional() private readonly notifications?: NotificationQueueService,
    @Optional() private readonly capitalBooks?: CapitalBooksService,
    @Optional() private readonly charges?: ChargesService,
  ) {}

  private assertYear(year: number) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100)
      throw new BadRequestException('Año inválido');
  }

  private async assertGroupCycle(groupId: string, year: number) {
    this.assertYear(year);
    return ((await this.reports.assertGroupCycle(groupId, year)) ?? {}) as { capital_books?: boolean };
  }

  private async lock(client: PoolClient, groupId: string, year: number) {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `annual-closeout:${groupId}:${year}`,
    ]);
  }

  private async cashState(groupId: string) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Guayaquil',
      year: 'numeric',
      month: 'numeric',
    }).formatToParts(new Date());
    const groupYear = Number(parts.find((part) => part.type === 'year')?.value);
    const groupMonth = Number(
      parts.find((part) => part.type === 'month')?.value,
    );
    const month = `${groupYear}-${String(groupMonth).padStart(2, '0')}`;
    const metrics = await this.reports.getMonthlyMetrics(groupId, month);
    return {
      available: money(metrics.global.physicalCash),
      collected: money(metrics.global.totalCollectedAllTime),
    };
  }

  /**
   * Lo que cada socio todavía debe al grupo. La gestión ya cubierta con su ahorro no cuenta:
   * su recibo ya viene con ese ahorro descontado (docs/pago-de-gestion.md); lo que puso el grupo
   * por él sí sigue siendo deuda.
   */
  private async outstandingDebts(groupId: string, year: number) {
    const advances = await adminFeeAdvancesByUser(this.db, groupId);
    const result = await this.db.query(
      `SELECT c.user_id,
              COALESCE(SUM(GREATEST(
                c.amount - GREATEST(COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0), 0), 0
              )), 0) AS outstanding
       FROM charges c
       WHERE c.group_id = $1 AND c.period <= $2
         AND c.type NOT IN ('fee', 'agasajo') AND c.status IN ('pending', 'partial')
       GROUP BY c.user_id`,
      [groupId, `${year}-12`],
    );
    return new Map<string, number>(
      (result.rows as { user_id: string; outstanding: string }[]).map((row) => {
        const advance = advances.get(row.user_id);
        const covered = advance ? advance.fee + advance.agasajo : 0;
        return [row.user_id, money(Math.max(0, Number(row.outstanding) - covered))];
      }),
    );
  }

  private async draftMembers(
    groupId: string,
    year: number,
    mode: AgasajoMode,
    selectedIds: Set<string>,
  ): Promise<CloseoutMember[]> {
    const distribution = await this.reports.getInterestDistribution(
      groupId,
      year,
    );
    // En borrador, el importe debe coincidir exactamente con «Con lo cobrado»
    // del reparto anual, incluidos sus ajustes de simulación. No usamos la
    // proyección de interés pendiente ni recalculamos una segunda distribución.
    if (distribution.current.unallocatedInterest > 0.009) {
      throw new ConflictException(
        distribution.current.suspensionUnallocated > 0.009
          ? 'No hay socios activos que cumplan el mínimo del ciclo para recibir el interés retenido a suspendidos; no se puede preparar un cierre pagadero'
          : 'Hay interés sin asignar; no se puede preparar un cierre pagadero',
      );
    }

    const savings = await this.db.query(
      `SELECT c.user_id, c.type,
              COALESCE(SUM(GREATEST(
                COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)
                - COALESCE((SELECT SUM(it.amount) FROM internal_transfers it WHERE it.from_charge_id = c.id), 0),
                0
              )), 0) AS refundable
       FROM charges c
       WHERE c.group_id = $1 AND c.type IN ('fee', 'agasajo') AND c.period <= $2
       GROUP BY c.user_id, c.type`,
      [groupId, `${year}-12`],
    );
    const savingsByMember = new Map<string, { fee: number; agasajo: number }>();
    for (const row of savings.rows as {
      user_id: string;
      type: 'fee' | 'agasajo';
      refundable: string;
    }[]) {
      const item = savingsByMember.get(row.user_id) || { fee: 0, agasajo: 0 };
      item[row.type] = money(Number(row.refundable));
      savingsByMember.set(row.user_id, item);
    }
    // Gestión cubierta con el ahorro y aún no pagada (docs/pago-de-gestion.md): ese dinero ya se
    // entregó a la administración, así que no se devuelve otra vez.
    for (const [userId, advance] of await adminFeeAdvancesByUser(this.db, groupId)) {
      const item = savingsByMember.get(userId) || { fee: 0, agasajo: 0 };
      item.fee = money(Math.max(0, item.fee - advance.fee));
      item.agasajo = money(Math.max(0, item.agasajo - advance.agasajo));
      savingsByMember.set(userId, item);
    }
    // Egresos no oficiales pagados con su ahorro de cuota (docs/pago-de-egreso-con-ahorro.md):
    // ese ahorro ya se usó, así que se entrega menos. El interés no cambia (se paga en diciembre).
    const savingsUsed = await liquiditySavingsUsedByUser(this.db, groupId);
    for (const [userId, used] of savingsUsed) {
      const item = savingsByMember.get(userId) || { fee: 0, agasajo: 0 };
      item.fee = money(Math.max(0, item.fee - used));
      savingsByMember.set(userId, item);
    }
    const interestDetails = describeCloseoutInterest(distribution.current);
    return distribution.current.distribution.map((member) => {
      const amounts = savingsByMember.get(member.userId) || {
        fee: 0,
        agasajo: 0,
      };
      return {
        userId: member.userId,
        fullName: member.fullName,
        status: member.status,
        feeRefund: amounts.fee,
        ...(savingsUsed.get(member.userId) ? { savingsUsed: money(savingsUsed.get(member.userId)!) } : {}),
        interestRefund: member.payout,
        interestGenerated: member.interestGenerated,
        interestBreakdown: interestDetails.get(member.userId),
        interestBeforeSuspension: member.interestBeforeSuspension,
        suspensionWithheld: member.suspensionWithheld,
        suspensionRedistribution: member.suspensionRedistribution,
        agasajoRefund:
          mode === 'all' ||
          (mode === 'selected' && selectedIds.has(member.userId))
            ? amounts.agasajo
            : 0,
        agasajoEligible: amounts.agasajo,
      };
    });
  }

  /** Préstamos, atrasos y multas de cada socio en el ciclo: base del ranking de premios. */
  private async performanceRows(groupId: string) {
    const result = await this.db.query(
      `SELECT gm.user_id,
              (SELECT COUNT(*)::int FROM loans l WHERE l.group_id = $1 AND l.user_id = gm.user_id
                 AND l.status IN ('active', 'approved', 'paid', 'completed')) AS loan_count,
              (SELECT COALESCE(SUM(COALESCE(l.original_amount, l.amount)), 0) FROM loans l WHERE l.group_id = $1
                 AND l.user_id = gm.user_id AND l.status IN ('active', 'approved', 'paid', 'completed')) AS lent,
              (SELECT COUNT(*)::int FROM charges c WHERE c.group_id = $1 AND c.user_id = gm.user_id
                 AND c.type IN ('loan_capital', 'loan_interest', 'loan_payment')
                 AND ((c.status = 'paid' AND c.paid_at > c.due_date)
                   OR (c.status IN ('pending', 'partial') AND c.due_date < NOW()))) AS late,
              (SELECT COALESCE(SUM(CASE WHEN c.type = 'fine' THEN LEAST(c.amount, COALESCE(c.paid_amount, 0))
                                        ELSE COALESCE(c.fine_amount, 0) END), 0)
                 FROM charges c WHERE c.group_id = $1 AND c.user_id = gm.user_id) AS fines_paid,
              EXISTS (SELECT 1 FROM charges c WHERE c.group_id = $1 AND c.user_id = gm.user_id
                 AND c.status IN ('pending', 'partial') AND c.due_date < NOW()
                 AND c.type <> 'extra_savings' AND NOT COALESCE(c.interest_waived, false)) AS overdue
       FROM group_members gm WHERE gm.group_id = $1`,
      [groupId],
    );
    return new Map(
      (result.rows as { user_id: string; loan_count: number; lent: string; late: number; fines_paid: string; overdue: boolean }[])
        .map((row) => [row.user_id, {
          loanCount: Number(row.loan_count),
          lentCents: cents(Number(row.lent)),
          lateInstallments: Number(row.late),
          finesPaidCents: cents(Number(row.fines_paid)),
          overdueAtClose: Boolean(row.overdue),
        }]),
    );
  }

  /**
   * Borrador del cierre 2027+: capital por bolsa, pérdidas y su cobertura, aporte y reparto de
   * premios, y el interés de cuota y agasajo con las normas del grupo (docs/ahorro-extra.md §2.6).
   */
  private async capitalDraft(
    groupId: string,
    year: number,
    mode: AgasajoMode,
    selectedIds: Set<string>,
    row: SettingRow | undefined,
  ): Promise<{ members: CloseoutMember[]; capital: CloseoutCapitalSummary }> {
    if (!this.capitalBooks) throw new ConflictException('Las bolsas de capital no están disponibles');
    const distribution = await this.reports.getInterestDistribution(groupId, year);
    if (distribution.current.unallocatedInterest > 0.009) {
      throw new ConflictException(
        'No hay socios activos que cumplan el mínimo del ciclo para recibir el interés retenido a suspendidos; no se puede preparar un cierre pagadero',
      );
    }
    const people = distribution.current.distribution;
    const memberIds = people.map((member) => member.userId);
    const rewardPercent = Number(distribution.current.policy.rewardPercent ?? 0);
    const [close, performance, cash, open, titles] = await Promise.all([
      this.reports.capitalCloseout(groupId, memberIds, rewardPercent, row?.loss_coverage ?? {}),
      this.performanceRows(groupId),
      loadGroupCash(this.db, groupId),
      this.db.query(
        `SELECT COUNT(*)::int AS n FROM extra_savings_withdrawals WHERE group_id = $1 AND status IN ('pending', 'approved')`,
        [groupId],
      ),
      this.capitalBooks.ventureTitles(groupId),
    ]);
    const byUser = new Map(people.map((member) => [member.userId, member]));
    const interestPaidCents = (userId: string) => cents(byUser.get(userId)?.interestGenerated || 0);

    const config = row?.rewards ?? null;
    let prizes: Record<string, number> = {};
    let rewardError: string | null = null;
    if (close.pool > 0) {
      if (!config?.winners?.length) {
        rewardError = 'Elige a quién premiar';
      } else {
        try {
          prizes = splitRewardPool(
            close.pool,
            config.winners.map((winner) => ({
              userId: winner.userId,
              interestPaidCents: interestPaidCents(winner.userId),
              percent: winner.percent,
              amountCents: winner.amount == null ? undefined : cents(winner.amount),
            })),
            config.mode,
          );
        } catch (error) {
          if (!(error instanceof RewardSplitError)) throw error;
          rewardError = error.message;
        }
      }
    }
    const ranking = rankPerformers(memberIds.map((userId) => ({
      userId,
      interestPaidCents: interestPaidCents(userId),
      loanCount: performance.get(userId)?.loanCount ?? 0,
      lentCents: performance.get(userId)?.lentCents ?? 0,
      lateInstallments: performance.get(userId)?.lateInstallments ?? 0,
      finesPaidCents: performance.get(userId)?.finesPaidCents ?? 0,
      overdueAtClose: performance.get(userId)?.overdueAtClose ?? false,
      suspended: byUser.get(userId)?.status === 'suspended',
    })));

    const interestDetails = describeCloseoutInterest(distribution.current);
    const members: CloseoutMember[] = people.map((member) => {
      const c = close.members[member.userId];
      const agasajo = Math.max(0, c.agasajoCapital);
      const capital: MemberCapitalDetail = {
        buckets: {
          fee: bucketDollars(c.buckets.fee),
          agasajo: bucketDollars(c.buckets.agasajo),
          extra: bucketDollars(c.buckets.extra),
        },
        rewardContribution: dollars(c.rewardContribution),
        interestPaid: member.interestGenerated,
        rewardReason: prizes[member.userId] && config ? REWARD_REASON[config.mode] : null,
      };
      return {
        userId: member.userId,
        fullName: member.fullName,
        status: member.status,
        feeRefund: dollars(Math.max(0, c.feeCapital)),
        interestRefund: member.payout,
        interestGenerated: member.interestGenerated,
        interestBreakdown: interestDetails.get(member.userId),
        interestBeforeSuspension: member.interestBeforeSuspension,
        suspensionWithheld: member.suspensionWithheld,
        suspensionRedistribution: member.suspensionRedistribution,
        agasajoRefund:
          mode === 'all' || (mode === 'selected' && selectedIds.has(member.userId))
            ? dollars(agasajo)
            : 0,
        agasajoEligible: dollars(agasajo),
        extraRefund: dollars(Math.max(0, c.extraRefund)),
        rewardAmount: dollars(prizes[member.userId] ?? 0),
        capital,
      };
    });

    const fundBefore = cents(cash.cash) - close.totalFree;
    return {
      members,
      capital: {
        rewardPercent: close.rewardPercent,
        totalEarned: dollars(close.totalEarned),
        earnedByBucket: Object.fromEntries(Object.entries(close.earnedByBucket).map(([k, v]) => [k, dollars(v)])),
        pool: dollars(close.pool),
        poolByBucket: Object.fromEntries(Object.entries(close.poolByBucket).map(([k, v]) => [k, dollars(v)])),
        somaEarned: dollars(close.somaEarned),
        somaContribution: dollars(close.somaContribution),
        rewards: {
          mode: config?.mode ?? null,
          winners: config?.winners ?? [],
          error: rewardError,
          prizes: Object.fromEntries(Object.entries(prizes).map(([k, v]) => [k, dollars(v)])),
        },
        ranking: ranking.map((item) => ({
          userId: item.userId,
          fullName: byUser.get(item.userId)?.fullName ?? 'Socio',
          rank: item.rank,
          interestPaid: dollars(item.interestPaidCents),
          loanCount: item.loanCount,
          lent: dollars(item.lentCents),
          lateInstallments: item.lateInstallments,
          finesPaid: dollars(item.finesPaidCents),
          warning: item.warning,
          prize: dollars(prizes[item.userId] ?? 0),
        })),
        ventures: close.ventures.map((venture) => ({
          key: venture.key,
          kind: venture.kind,
          id: venture.id,
          title: titles.get(venture.key) ?? (venture.kind === 'loan' ? 'Préstamo' : 'Actividad'),
          principal: dollars(venture.principal),
          pending: dollars(venture.pending),
          coverable: dollars(venture.coverable),
          covered: dollars(venture.covered),
          byBucket: Object.fromEntries((['fee', 'agasajo', 'extra', 'soma'] as const).map((bucket) => [
            bucket,
            dollars(venture.shares.filter((share) => share.bucket === bucket).reduce((sum, share) => sum + share.lent, 0)),
          ])),
          financiers: new Set(venture.shares.filter((share) => share.userId).map((share) => share.userId)).size,
        })),
        // El Fondo SOMA paga la cobertura y también su aporte al fondo de premios (lo que ganó
        // como financiador ya está dentro de su efectivo).
        fund: {
          before: dollars(fundBefore),
          covered: dollars(close.totalCovered),
          after: dollars(fundBefore - close.totalCovered - close.somaContribution),
        },
        openWithdrawals: Number((open.rows[0] as { n: number } | undefined)?.n ?? 0),
        frozenVentures: close.ventures.map(({ key, pending, covered, returned, shares }) => ({
          key, pending, covered, returned,
          shares: shares.map(({ userId, bucket, lent, covered: c }) => ({ userId, bucket, lent, covered: c })),
        })),
        lateRecovery: 0,
      },
    };
  }

  /** Lo cobrado después de aprobar de lo que había quedado afuera (§2.7), por socio, en dólares. */
  private async recoveryByMember(groupId: string, capital: CloseoutCapitalSummary | undefined | null) {
    if (!capital?.frozenVentures?.length || !this.capitalBooks) return {} as Record<string, number>;
    const books = await this.capitalBooks.loadBooks(this.db, groupId);
    const live = Object.fromEntries(
      books.ventures.map((venture) => [
        `${venture.kind}:${venture.id}`,
        venture.capitalReturnedCents + venture.interestReturnedCents,
      ]),
    );
    return Object.fromEntries(
      Object.entries(lateRecovery(capital.frozenVentures, live)).map(([userId, c]) => [userId, dollars(c)]),
    );
  }

  /** Socios de un cierre aprobado con lo recuperado después de aprobar ya sumado. */
  private async frozenMembers(groupId: string, snapshot: NonNullable<SettingRow['snapshot']>) {
    const recovery = await this.recoveryByMember(groupId, snapshot.capital);
    return snapshot.members.map((member) =>
      snapshot.capital ? { ...member, recoveryAmount: recovery[member.userId] ?? 0 } : member,
    );
  }

  /**
   * El cierre de un socio para su propio panel. Solo existe después de aprobar (antes los montos
   * cambian con cada cobro y el agasajo aún no se decide) y solo trae SUS datos: ni la lista del
   * grupo ni los montos de otros socios.
   */
  async getMineBySlugOrId(userId: string, slugOrId: string) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
    const groupRes = await this.db.query(
      `SELECT g.id, g.cycle_year FROM savings_groups g WHERE ${isUuid ? 'g.id = $1::uuid' : 'g.slug = $1'}`,
      [slugOrId],
    );
    const group = groupRes.rows[0] as { id: string; cycle_year: number } | undefined;
    if (!group) throw new NotFoundException('Grupo no encontrado');
    const member = await this.db.query(
      'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2',
      [group.id, userId],
    );
    if (!member.rows.length) throw new ForbiddenException('No perteneces a este grupo');
    const year = Number(group.cycle_year);
    const setting = await this.db.query(
      'SELECT status, snapshot, frozen_at FROM annual_closeouts WHERE group_id = $1 AND year = $2',
      [group.id, year],
    );
    const row = setting.rows[0] as Pick<SettingRow, 'status' | 'snapshot' | 'frozen_at'> | undefined;
    if (row?.status !== 'frozen' || !row.snapshot) {
      return { groupId: group.id, year, status: 'pending' as const };
    }
    const own = (await this.frozenMembers(group.id, row.snapshot)).find((item) => item.userId === userId);
    if (!own) return { groupId: group.id, year, status: 'pending' as const };
    const payouts = await this.db.query(
      `SELECT amount, paid_at, method FROM annual_closeout_payouts
       WHERE group_id = $1 AND year = $2 AND user_id = $3 AND reversed_at IS NULL ORDER BY paid_at, created_at`,
      [group.id, year, userId],
    );
    const delivered = (payouts.rows as { amount: string; paid_at: Date; method: PayoutMethod }[]).map((item) => ({
      amount: Number(item.amount),
      paidAt: item.paid_at,
      method: item.method,
    }));
    const balance = closeoutBalance(own, delivered.reduce((sum, item) => sum + item.amount, 0));
    return {
      groupId: group.id,
      year,
      status: 'frozen' as const,
      frozenAt: row.frozen_at,
      thresholdPercent: own.interestBreakdown?.group.policy?.thresholdPercent ?? 65,
      member: {
        feeRefund: balance.feeRefund,
        interestRefund: balance.interestRefund,
        agasajoRefund: balance.agasajoRefund,
        agasajoEligible: balance.agasajoEligible ?? 0,
        extraRefund: balance.extraRefund ?? 0,
        rewardAmount: balance.rewardAmount ?? 0,
        recoveryAmount: balance.recoveryAmount ?? 0,
        suspensionWithheld: balance.suspensionWithheld ?? 0,
        capital: balance.capital ?? null,
        entitlement: balance.entitlement,
        paid: balance.paid,
        remaining: balance.remaining,
        paymentStatus: balance.paymentStatus,
      },
      interestLines: closeoutInterestLines(own),
      payouts: delivered,
    };
  }

  async getPreview(groupId: string, year: number) {
    const groupRow = await this.assertGroupCycle(groupId, year);
    const [setting, selections, payouts, attempts] = await Promise.all([
      this.db.query(
        'SELECT * FROM annual_closeouts WHERE group_id = $1 AND year = $2',
        [groupId, year],
      ),
      this.db.query(
        'SELECT user_id FROM annual_closeout_agasajo_members WHERE group_id = $1 AND year = $2',
        [groupId, year],
      ),
      this.db.query(
        `SELECT p.*, u.first_name, u.middle_name, u.second_name, u.second_last_name,
                proof.id AS proof_id, notice.status AS notification_status,
                notice.error AS notification_error, notice.sent_at AS notification_sent_at
                , notice.message AS notification_message
                , (SELECT COUNT(*)::int FROM annual_closeout_delivery_attempts attempt WHERE attempt.payout_id = p.id) AS notification_attempts
                , correction.status AS correction_status, correction.error AS correction_error
                , ${fullNameSql('b')} AS beneficiary_name
                , (SELECT json_agg(json_build_object('type', c.type, 'period', c.period, 'amount', va.amount) ORDER BY c.due_date, c.period)
                     FROM voucher_allocations va JOIN charges c ON c.id = va.charge_id
                    WHERE va.voucher_id = p.voucher_id) AS fund_items
         FROM annual_closeout_payouts p
         LEFT JOIN users u ON u.id = p.user_id
         LEFT JOIN users b ON b.id = p.beneficiary_user_id
         LEFT JOIN annual_closeout_payout_proofs proof ON proof.payout_id = p.id
         LEFT JOIN notification_logs notice ON notice.closeout_payout_id = p.id
         LEFT JOIN notification_logs correction ON correction.closeout_reversal_payout_id = p.id
         WHERE p.group_id = $1 AND p.year = $2 ORDER BY p.paid_at DESC, p.created_at DESC`,
        [groupId, year],
      ),
      this.db.query(
        `SELECT attempt.id, attempt.payout_id, attempt.phone, attempt.status,
                attempt.error, attempt.created_at, attempt.completed_at
         FROM annual_closeout_delivery_attempts attempt
         JOIN annual_closeout_payouts payout ON payout.id = attempt.payout_id
         WHERE payout.group_id = $1 AND payout.year = $2
         ORDER BY attempt.created_at DESC`,
        [groupId, year],
      ),
    ]);
    const row = setting.rows[0] as SettingRow | undefined;
    const mode: AgasajoMode = row?.agasajo_mode || 'none';
    const selectedIds = new Set<string>(
      (selections.rows as { user_id: string }[]).map((item) => item.user_id),
    );
    let base: CloseoutMember[];
    let capital: CloseoutCapitalSummary | null = null;
    if (row?.status === 'frozen') {
      base = row.snapshot ? await this.frozenMembers(groupId, row.snapshot) : [];
      if (row.snapshot?.capital) {
        capital = {
          ...row.snapshot.capital,
          lateRecovery: money(base.reduce((sum, member) => sum + (member.recoveryAmount || 0), 0)),
        };
      }
    } else if (usesCapitalBooks(groupRow.capital_books)) {
      ({ members: base, capital } = await this.capitalDraft(groupId, year, mode, selectedIds, row));
    } else {
      base = await this.draftMembers(groupId, year, mode, selectedIds);
    }
    const payoutRows = payouts.rows as PayoutRow[];
    const attemptRows = attempts.rows as {
      id: string;
      payout_id: string;
      phone: string;
      status: string;
      error: string | null;
      created_at: Date;
      completed_at: Date | null;
    }[];
    const activePayouts = payoutRows.filter((item) => !item.reversed_at);
    const paidByMember = new Map<string, number>();
    // Fondo del cierre (docs/fondo-del-cierre.md): lo descontado para pagar valores pendientes.
    const fundByMember = new Map<string, number>();
    for (const item of activePayouts) {
      paidByMember.set(
        item.user_id,
        money((paidByMember.get(item.user_id) || 0) + Number(item.amount)),
      );
      if (item.method === 'fund') {
        fundByMember.set(item.user_id, money((fundByMember.get(item.user_id) || 0) + Number(item.amount)));
      }
    }
    const members = base.map((member) =>
      closeoutBalance(member, paidByMember.get(member.userId) || 0),
    );
    const totalEntitlement = money(
      members.reduce((sum, member) => sum + member.entitlement, 0),
    );
    const totalPaid = money(
      activePayouts.reduce((sum, item) => sum + Number(item.amount), 0),
    );
    const [cash, debts, contacts] = await Promise.all([
      this.cashState(groupId),
      this.outstandingDebts(groupId, year),
      loadNoticeRecipients(this.db, groupId, members.map((member) => member.userId)),
    ]);
    // Teléfono al que irá el aviso de su entrega: el suyo o el de su jefe de familia.
    const phones = new Map<string, string>(
      [...contacts.entries()].map(([userId, list]) => [userId, list[0]?.phone || '']),
    );
    const membersWithDebt = members.map((member) => ({
      ...member,
      outstandingDebt: debts.get(member.userId) || 0,
      phone: phones.get(member.userId) || null,
      fundDebited: fundByMember.get(member.userId) || 0,
    }));
    return {
      groupId,
      year,
      status: row?.status || 'draft',
      mode,
      selectedUserIds: [...selectedIds],
      frozenAt: row?.frozen_at || null,
      groupName: row?.snapshot?.groupName || null,
      cashAvailable: cash.available,
      collectedAllTime: cash.collected,
      totals: {
        entitlement: totalEntitlement,
        paid: totalPaid,
        remaining: money(
          members.reduce((sum, member) => sum + member.remaining, 0),
        ),
      },
      members: membersWithDebt,
      capital,
      payouts: payoutRows.map((item) => ({
        id: item.id,
        userId: item.user_id,
        fullName: [
          [item.second_name, item.second_last_name].filter(Boolean).join(' '),
          [item.first_name, item.middle_name].filter(Boolean).join(' '),
        ]
          .filter(Boolean)
          .join(' - '),
        amount: Number(item.amount),
        feeAmount: Number(item.fee_amount),
        interestAmount: Number(item.interest_amount),
        agasajoAmount: Number(item.agasajo_amount),
        extraAmount: Number(item.extra_amount || 0),
        rewardAmount: Number(item.reward_amount || 0),
        recoveryAmount: Number(item.recovery_amount || 0),
        paidAt: item.paid_at,
        method: item.method,
        reference: item.reference,
        reversedAt: item.reversed_at,
        reversalReason: item.reversal_reason,
        proofId: item.proof_id || null,
        notificationStatus: item.notification_status || null,
        notificationError: item.notification_error || null,
        notificationSentAt: item.notification_sent_at || null,
        notificationMessage: item.notification_message || null,
        notificationAttempts: Number(item.notification_attempts || 0),
        correctionStatus: item.correction_status || null,
        correctionError: item.correction_error || null,
        voucherId: item.voucher_id || null,
        beneficiaryUserId: item.beneficiary_user_id || null,
        beneficiaryName: item.beneficiary_name || null,
        fundItems: (item.fund_items || []).map((fundItem) => ({ ...fundItem, amount: Number(fundItem.amount) })),
        attempts: attemptRows
          .filter((attempt) => attempt.payout_id === item.id)
          .map((attempt) => ({
            id: attempt.id,
            phone: attempt.phone,
            status: attempt.status,
            error: attempt.error,
            createdAt: attempt.created_at,
            completedAt: attempt.completed_at,
          })),
      })),
    };
  }

  async setAgasajoMode(
    groupId: string,
    year: number,
    mode: AgasajoMode,
    userIds: string[],
    actor: string,
  ) {
    await this.assertGroupCycle(groupId, year);
    if (!['none', 'all', 'selected'].includes(mode))
      throw new BadRequestException('Modo de agasajo inválido');
    const uniqueIds = [...new Set(userIds)];
    if (mode === 'selected' && uniqueIds.length === 0)
      throw new BadRequestException('Selecciona al menos un socio');
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      await this.lock(client, groupId, year);
      const existing = await client.query<{ status: string }>(
        'SELECT status FROM annual_closeouts WHERE group_id = $1 AND year = $2',
        [groupId, year],
      );
      if (existing.rows[0]?.status === 'frozen')
        throw new ConflictException('El cierre aprobado ya no admite cambios');
      if (mode === 'selected') {
        const valid = await client.query(
          'SELECT user_id FROM group_members WHERE group_id = $1 AND user_id = ANY($2::uuid[])',
          [groupId, uniqueIds],
        );
        if (valid.rows.length !== uniqueIds.length)
          throw new BadRequestException(
            'La selección contiene socios ajenos al grupo',
          );
      }
      await client.query(
        `INSERT INTO annual_closeouts (group_id, year, agasajo_mode, updated_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (group_id, year) DO UPDATE SET agasajo_mode = EXCLUDED.agasajo_mode,
           updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [groupId, year, mode, actor],
      );
      await client.query(
        'DELETE FROM annual_closeout_agasajo_members WHERE group_id = $1 AND year = $2',
        [groupId, year],
      );
      if (mode === 'selected') {
        await client.query(
          `INSERT INTO annual_closeout_agasajo_members (group_id, year, user_id)
           SELECT $1, $2, UNNEST($3::uuid[])`,
          [groupId, year, uniqueIds],
        );
      }
      await client.query('COMMIT');
      return this.getPreview(groupId, year);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** Guarda en el borrador una decisión del cierre 2027+ (premios o cobertura de pérdidas). */
  private async saveCapitalDraft(
    groupId: string,
    year: number,
    column: 'rewards' | 'loss_coverage',
    value: unknown,
    actor: string,
  ) {
    const groupRow = await this.assertGroupCycle(groupId, year);
    if (!usesCapitalBooks(groupRow.capital_books))
      throw new BadRequestException('Solo los grupos con bolsas de capital tienen premios y cobertura');
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      await this.lock(client, groupId, year);
      const existing = await client.query<{ status: string }>(
        'SELECT status FROM annual_closeouts WHERE group_id = $1 AND year = $2',
        [groupId, year],
      );
      if (existing.rows[0]?.status === 'frozen')
        throw new ConflictException('El cierre aprobado ya no admite cambios');
      await client.query(
        `INSERT INTO annual_closeouts (group_id, year, ${column}, updated_by) VALUES ($1, $2, $3::jsonb, $4)
         ON CONFLICT (group_id, year) DO UPDATE SET ${column} = EXCLUDED.${column},
           updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [groupId, year, JSON.stringify(value), actor],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return this.getPreview(groupId, year);
  }

  /** Premiados y modo de reparto del fondo de premios (docs/ahorro-extra.md §2.9). */
  async setRewards(
    groupId: string,
    year: number,
    body: { mode: RewardSplitMode; winners: Array<{ userId: string; percent?: number; amount?: number }> },
    actor: string,
  ) {
    if (!REWARD_MODES.includes(body.mode)) throw new BadRequestException('Modo de reparto inválido');
    const winners = (body.winners ?? []).map((winner) => ({
      userId: winner.userId,
      ...(body.mode === 'manual_percent' ? { percent: Number(winner.percent) } : {}),
      ...(body.mode === 'manual_amount' ? { amount: money(Number(winner.amount)) } : {}),
    }));
    const ids = winners.map((winner) => winner.userId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Una persona no puede repetirse en los premios');
    if (winners.some((w) => [w.percent, w.amount].some((v) => v !== undefined && (!Number.isFinite(v) || v < 0))))
      throw new BadRequestException('Los porcentajes y montos deben ser números positivos');
    if (ids.length) {
      const valid = await this.db.query(
        'SELECT user_id FROM group_members WHERE group_id = $1 AND user_id = ANY($2::uuid[])',
        [groupId, ids],
      );
      if (valid.rows.length !== ids.length)
        throw new BadRequestException('La selección contiene socios ajenos al grupo');
    }
    return this.saveCapitalDraft(groupId, year, 'rewards', { mode: body.mode, winners }, actor);
  }

  /**
   * Cuánto de cada préstamo o actividad que no volvió cubre el Fondo SOMA (§2.7). Se guarda en
   * centavos por clave; el cálculo la recorta a lo que los socios tienen afuera.
   */
  async setLossCoverage(
    groupId: string,
    year: number,
    body: { coverage: Array<{ key: string; amount: number }> },
    actor: string,
  ) {
    const coverage: Record<string, number> = {};
    for (const item of body.coverage ?? []) {
      if (!/^(loan|activity):[0-9a-f-]{36}$/i.test(item.key ?? ''))
        throw new BadRequestException('Préstamo o actividad inválido');
      const amount = Number(item.amount);
      if (!Number.isFinite(amount) || amount < 0)
        throw new BadRequestException('El monto a cubrir debe ser un número positivo');
      if (cents(amount) > 0) coverage[item.key] = cents(amount);
    }
    return this.saveCapitalDraft(groupId, year, 'loss_coverage', coverage, actor);
  }

  async freeze(groupId: string, year: number, actor: string) {
    await this.assertGroupCycle(groupId, year);
    const groupDate = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Guayaquil',
      year: 'numeric',
      month: 'numeric',
    }).formatToParts(new Date());
    const currentYear = Number(
      groupDate.find((part) => part.type === 'year')?.value,
    );
    const currentMonth = Number(
      groupDate.find((part) => part.type === 'month')?.value,
    );
    if (currentYear < year || (currentYear === year && currentMonth < 12)) {
      throw new ConflictException(
        'El cierre solo se puede aprobar desde diciembre del año correspondiente',
      );
    }
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      await this.lock(client, groupId, year);
      await client.query('SELECT id FROM savings_groups WHERE id = $1 FOR UPDATE', [groupId]);
      const existing = await client.query<{ status: string }>(
        'SELECT status FROM annual_closeouts WHERE group_id = $1 AND year = $2',
        [groupId, year],
      );
      if (existing.rows[0]?.status === 'frozen')
        throw new ConflictException('El cierre ya fue aprobado');
      const preview = await this.getPreview(groupId, year);
      if (!preview.members.length)
        throw new ConflictException('El grupo no tiene socios para cerrar');
      if (preview.capital) {
        if (preview.capital.openWithdrawals > 0)
          throw new ConflictException(
            'Hay retiros de ahorro extra sin cerrar: entrégalos o ciérralos antes de aprobar',
          );
        if (preview.capital.rewards.error)
          throw new ConflictException(`Premios: ${preview.capital.rewards.error}`);
      }
      const loans = await this.db.query(
        `SELECT user_id, COUNT(*)::int AS loan_count,
                COALESCE(SUM(original_amount), 0) AS capital
         FROM loans WHERE group_id = $1 AND status IN ('active', 'approved', 'paid')
           AND created_at >= $2 AND created_at < $3
         GROUP BY user_id`,
        [groupId, `${year}-01-01`, `${year + 1}-01-01`],
      );
      const group = await this.db.query(
        'SELECT name FROM savings_groups WHERE id = $1',
        [groupId],
      );
      const fines = await this.db.query(
        `SELECT user_id,
                COALESCE(SUM(CASE WHEN type = 'fine' THEN amount ELSE COALESCE(fine_amount, 0) END), 0) AS registered,
                COALESCE(SUM(CASE WHEN type = 'fine' THEN LEAST(amount, COALESCE(paid_amount, 0)) ELSE COALESCE(fine_amount, 0) END), 0) AS paid
         FROM charges WHERE group_id = $1 AND period >= $2 AND period <= $3
         GROUP BY user_id`,
        [groupId, `${year}-01`, `${year}-12`],
      );
      const finesByMember = new Map<
        string,
        { finesRegistered: number; finesPaid: number }
      >(
        (
          fines.rows as { user_id: string; registered: string; paid: string }[]
        ).map((fine) => [
          fine.user_id,
          {
            finesRegistered: money(Number(fine.registered)),
            finesPaid: money(Number(fine.paid)),
          },
        ]),
      );
      const loansByMember = new Map<
        string,
        { loanCount: number; loanCapitalDisbursed: number }
      >(
        (
          loans.rows as {
            user_id: string;
            loan_count: number;
            capital: string;
          }[]
        ).map((loan) => [
          loan.user_id,
          {
            loanCount: Number(loan.loan_count),
            loanCapitalDisbursed: money(Number(loan.capital)),
          },
        ]),
      );
      await client.query(
        `INSERT INTO annual_closeouts (group_id, year, agasajo_mode, status, snapshot, frozen_at, frozen_by)
         VALUES ($1, $2, $3, 'frozen', $4::jsonb, NOW(), $5)
         ON CONFLICT (group_id, year) DO UPDATE SET status = 'frozen', snapshot = EXCLUDED.snapshot,
             frozen_at = EXCLUDED.frozen_at, frozen_by = EXCLUDED.frozen_by, updated_at = NOW()`,
        [
          groupId,
          year,
          preview.mode,
          JSON.stringify({
            version: preview.capital ? 4 : 3,
            groupName: group.rows[0]?.name || 'Grupo de ahorro',
            ...(preview.capital ? { capital: preview.capital } : {}),
            members: preview.members.map(
              ({
                userId,
                fullName,
                status,
                feeRefund,
                interestRefund,
                interestGenerated,
                interestBreakdown,
                interestBeforeSuspension,
                suspensionWithheld,
                suspensionRedistribution,
                agasajoRefund,
                agasajoEligible,
                outstandingDebt,
                extraRefund,
                rewardAmount,
                capital,
              }) => ({
                userId,
                fullName,
                status,
                feeRefund,
                interestRefund,
                interestGenerated,
                interestBreakdown,
                loanCount: loansByMember.get(userId)?.loanCount || 0,
                loanCapitalDisbursed:
                  loansByMember.get(userId)?.loanCapitalDisbursed || 0,
                finesRegistered:
                  finesByMember.get(userId)?.finesRegistered || 0,
                finesPaid: finesByMember.get(userId)?.finesPaid || 0,
                interestBeforeSuspension,
                suspensionWithheld,
                suspensionRedistribution,
                agasajoRefund,
                agasajoEligible,
                outstandingDebt,
                ...(capital ? { extraRefund, rewardAmount, capital } : {}),
              }),
            ),
          }),
          actor,
        ],
      );
      await client.query('COMMIT');
      return this.getPreview(groupId, year);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async recordPayout(
    groupId: string,
    year: number,
    body: {
      userId: string;
      amount: number;
      paidAt: string;
      method: PayoutMethod;
      reference: string;
      idempotencyKey: string;
      debtReviewed: boolean;
      proofId?: string;
    },
    actor: string,
  ) {
    await this.assertGroupCycle(groupId, year);
    if (
      !Number.isFinite(body.amount) ||
      cents(body.amount) <= 0 ||
      Math.abs(body.amount * 100 - cents(body.amount)) > 0.001
    )
      throw new BadRequestException('Importe inválido');
    if (body.method === 'fund')
      throw new BadRequestException('Los descuentos del fondo se registran con «Descontar»');
    // La transferencia («Ya le transferí») puede ir sin referencia ni comprobante: el aviso sale
    // igual, con lo que haya (docs/fondo-del-cierre.md). En efectivo u otro medio, la referencia
    // sigue siendo la constancia.
    if (body.method !== 'transfer' && !body.reference?.trim())
      throw new BadRequestException('Indica una referencia de entrega');
    const reference = (body.reference || '').trim();
    const paidAt = new Date(body.paidAt);
    if (
      Number.isNaN(paidAt.getTime()) ||
      paidAt.getTime() > Date.now() + 300000
    )
      throw new BadRequestException('Fecha de entrega inválida');
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      await this.lock(client, groupId, year);
      const duplicate = await client.query<{ id: string }>(
        'SELECT id FROM annual_closeout_payouts WHERE group_id = $1 AND idempotency_key = $2',
        [groupId, body.idempotencyKey],
      );
      if (duplicate.rows.length) {
        await client.query('COMMIT');
        return { id: duplicate.rows[0].id, duplicate: true };
      }
      const closeout = await client.query<{
        snapshot: { groupName?: string; members: CloseoutMember[] };
        frozen_at: Date;
      }>(
        'SELECT snapshot, frozen_at FROM annual_closeouts WHERE group_id = $1 AND year = $2 AND status = $3',
        [groupId, year, 'frozen'],
      );
      if (!closeout.rows.length)
        throw new ConflictException('Aprueba primero el cierre anual');
      if (paidAt < new Date(closeout.rows[0].frozen_at))
        throw new BadRequestException(
          'La entrega no puede ser anterior a la aprobación',
        );
      const snapshotMembers = await this.frozenMembers(groupId, closeout.rows[0].snapshot);
      const member: CloseoutMember | undefined = snapshotMembers.find(
        (item: CloseoutMember) => item.userId === body.userId,
      );
      if (!member)
        throw new NotFoundException('Socio no incluido en el cierre aprobado');
      let proof:
        | {
            id: string;
            content: Buffer;
            mime_type: 'image/jpeg' | 'image/png' | 'application/pdf';
            file_name: string;
          }
        | undefined;
      if (body.proofId) {
        const proofResult = await client.query(
          `SELECT id, content, mime_type, file_name FROM annual_closeout_payout_proofs
           WHERE id = $1 AND group_id = $2 AND year = $3 AND user_id = $4 AND payout_id IS NULL FOR UPDATE`,
          [body.proofId, groupId, year, body.userId],
        );
        proof = proofResult.rows[0];
        if (!proof)
          throw new BadRequestException(
            'El comprobante no pertenece a esta entrega o ya fue utilizado',
          );
      }
      const previous = await client.query<{
        amount: string;
        fee: string;
        interest: string;
        agasajo: string;
        extra: string;
        reward: string;
        recovery: string;
      }>(
        `SELECT COALESCE(SUM(amount), 0) AS amount, COALESCE(SUM(fee_amount), 0) AS fee,
                COALESCE(SUM(interest_amount), 0) AS interest, COALESCE(SUM(agasajo_amount), 0) AS agasajo,
                COALESCE(SUM(extra_amount), 0) AS extra, COALESCE(SUM(reward_amount), 0) AS reward,
                COALESCE(SUM(recovery_amount), 0) AS recovery
         FROM annual_closeout_payouts WHERE group_id = $1 AND year = $2 AND user_id = $3 AND reversed_at IS NULL`,
        [groupId, year, body.userId],
      );
      const paid = previous.rows[0];
      if (cents(body.amount) > closeoutEntitlementCents(member) - cents(Number(paid.amount))) {
        throw new ConflictException(
          'La entrega supera el saldo pendiente del socio',
        );
      }
      const debts = await this.outstandingDebts(groupId, year);
      if ((debts.get(body.userId) || 0) > 0.009 && body.debtReviewed !== true) {
        throw new ConflictException(
          'El socio tiene obligaciones pendientes; revisa y confirma antes de entregar',
        );
      }
      const cash = await this.cashState(groupId);
      if (cents(body.amount) > cents(cash.available))
        throw new ConflictException(
          'No hay efectivo disponible suficiente para esta entrega',
        );
      const split = splitCloseoutPayment(
        member,
        {
          fee: Number(paid.fee),
          interest: Number(paid.interest),
          agasajo: Number(paid.agasajo),
          extra: Number(paid.extra || 0),
          reward: Number(paid.reward || 0),
          recovery: Number(paid.recovery || 0),
        },
        body.amount,
      );
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO annual_closeout_payouts
         (group_id, year, user_id, amount, fee_amount, interest_amount, agasajo_amount, extra_amount, reward_amount, recovery_amount,
          paid_at, method, reference, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [
          groupId,
          year,
          body.userId,
          money(body.amount),
          split.fee,
          split.interest,
          split.agasajo,
          split.extra,
          split.reward,
          split.recovery,
          paidAt,
          body.method,
          reference,
          body.idempotencyKey,
          actor,
        ],
      );
      if (proof) {
        await client.query(
          'UPDATE annual_closeout_payout_proofs SET payout_id = $2 WHERE id = $1',
          [proof.id, inserted.rows[0].id],
        );
      }
      let notification: {
        id: string;
        phone: string;
        message: string;
        payoutId: string;
        attemptId: string;
      } | null = null;
      if (body.method === 'transfer') {
        const contact = await client.query<{ group_name: string }>(
          'SELECT name AS group_name FROM savings_groups WHERE id = $1',
          [groupId],
        );
        // Un solo destinatario por entrega (lleva el comprobante y sus reintentos): quien
        // recibe los avisos del socio; con «ambos», el propio socio.
        const reader = (await noticeRecipientsFor(client, groupId, body.userId))[0];
        const paidTotal = money(Number(paid.amount) + body.amount);
        const message = buildAnnualCloseoutMessage({
          recipientName: reader ? greetingFields(reader).recipientName : null,
          isSoma: reader?.isSoma ?? false,
          groupName:
            closeout.rows[0].snapshot.groupName ||
            contact.rows[0]?.group_name ||
            'Grupo de ahorro',
          year,
          // La deuda de hoy, no la de la foto: lo pagado con el fondo ya no se debe.
          member: { ...member, outstandingDebt: debts.get(body.userId) || 0 },
          groupMembers: snapshotMembers,
          fundDebits: await this.fundDebitsForMessage(client, groupId, year, body.userId),
          hasProof: !!proof,
          amount: money(body.amount),
          feeAmount: split.fee,
          interestAmount: split.interest,
          agasajoAmount: split.agasajo,
          extraAmount: split.extra,
          rewardAmount: split.reward,
          recoveryAmount: split.recovery,
          paidTotal,
          paidAt,
          reference,
        });
        const phone = reader?.phone || '';
        const notice = await client.query<{ id: string }>(
          `INSERT INTO notification_logs
           (group_id, user_id, member_name, phone, category, subtype, message, status, error, closeout_payout_id)
           VALUES ($1, $2, $3, $4, 'custom', 'annual_closeout_payout', $5, $6, $7, $8) RETURNING id`,
          [
            groupId,
            body.userId,
            member.fullName,
            phone,
            message,
            phone ? 'queued' : 'failed',
            phone ? null : 'El socio no tiene teléfono registrado',
            inserted.rows[0].id,
          ],
        );
        if (phone) {
          const attempt = await client.query<{ id: string }>(
            `INSERT INTO annual_closeout_delivery_attempts (payout_id, phone, status)
             VALUES ($1, $2, 'queued') RETURNING id`,
            [inserted.rows[0].id, phone],
          );
          notification = {
            id: notice.rows[0].id,
            phone,
            message,
            payoutId: inserted.rows[0].id,
            attemptId: attempt.rows[0].id,
          };
        }
      }
      await client.query('COMMIT');
      if (notification) this.enqueuePayoutNotification(notification, proof ?? null);
      return { id: inserted.rows[0].id, duplicate: false };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Valores pendientes de `userId` que se pueden pagar con un fondo del cierre, con su multa al
   * día (docs/fondo-del-cierre.md). Sin cuotas, agasajo ni ahorro extra (ver `fundPayable`), y sin
   * la gestión ya cubierta con su propio ahorro (ese dinero ya se descontó de su cierre).
   */
  private async loadFundCharges(
    client: PoolClient,
    groupId: string,
    userId: string,
    ids: string[] | null,
  ): Promise<FundCharge[]> {
    if (!this.charges) throw new Error('ChargesService no disponible');
    const advanced = (await adminFeePayoutsReady(client))
      ? `AND NOT EXISTS (SELECT 1 FROM admin_fee_advances a WHERE a.charge_id = c.id AND (a.fee_out + a.agasajo_out) > 0)`
      : '';
    const res = await client.query(
      `SELECT c.id, c.type, c.period, c.due_date, c.amount, c.paid_amount, c.fine_amount, c.rules_config,
              c.interest_waived, c.loan_id, c.group_id, c.user_id
         FROM charges c
        WHERE c.group_id = $1 AND c.user_id = $2 AND c.status IN ('pending', 'partial')
          AND c.type <> ALL($3::text[]) ${advanced}
          ${ids ? 'AND c.id = ANY($4::uuid[])' : ''}
        ORDER BY c.due_date, c.period
        ${ids ? 'FOR UPDATE OF c' : ''}`,
      ids ? [groupId, userId, [...FUND_PAYABLE_EXCLUDED], ids] : [groupId, userId, [...FUND_PAYABLE_EXCLUDED]],
    );
    const asOf = new Date();
    const out: FundCharge[] = [];
    for (const row of res.rows as Array<Record<string, unknown> & {
      id: string; type: string; period: string; due_date: Date | null; amount: string; paid_amount: string | null; fine_amount: string | null;
    }>) {
      if (!fundPayable(row.type)) continue;
      const basePaid = Math.max(0, Number(row.paid_amount || 0) - Number(row.fine_amount || 0));
      out.push({
        id: row.id,
        type: row.type,
        period: row.period,
        dueDate: row.due_date,
        pendingBase: money(Math.max(0, Number(row.amount) - basePaid)),
        fine: money(await this.charges.liveFineForCharge(client, row, groupId, asOf)),
      });
    }
    return out;
  }

  /** Lo que queda en el fondo de un socio (centavos): lo que le toca menos lo entregado o descontado. */
  private async fundAvailableCents(client: PoolClient, groupId: string, year: number, member: CloseoutMember) {
    const paid = await client.query<{ amount: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS amount FROM annual_closeout_payouts
        WHERE group_id = $1 AND year = $2 AND user_id = $3 AND reversed_at IS NULL`,
      [groupId, year, member.userId],
    );
    return closeoutEntitlementCents(member) - cents(Number(paid.rows[0]?.amount || 0));
  }

  /** Para el diálogo «Descontar»: los valores pendientes de una persona del grupo. */
  async fundCharges(groupId: string, year: number, userId: string) {
    await this.assertGroupCycle(groupId, year);
    const member = await this.db.query('SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
    if (!member.rows.length) throw new NotFoundException('La persona no es socia de este grupo');
    const charges = await this.loadFundCharges(this.db as unknown as PoolClient, groupId, userId, null);
    return {
      charges: charges.map((charge) => ({ ...charge, total: money(charge.pendingBase + charge.fine) })),
      owed: money(charges.reduce((sum, charge) => sum + charge.pendingBase + charge.fine, 0)),
    };
  }

  /**
   * Descontar del fondo del cierre de `userId` para pagar valores pendientes de
   * `beneficiaryUserId` (él mismo u otra persona del grupo). El dinero no sale ni entra a la
   * caja: se registra como una entrega `fund` (sale del cierre) ligada al comprobante interno que
   * paga esos cargos (entra a la caja). Después del COMMIT avisa por WhatsApp al dueño del fondo y,
   * si los valores eran de otra persona, a ella (`notifyFundDebit`; decisión del usuario 18 dic
   * 2026: antes no avisaba). El descuento también se cuenta en el aviso de la transferencia final.
   * Con `preview`, solo calcula.
   */
  async fundDebit(
    groupId: string,
    year: number,
    body: { userId: string; beneficiaryUserId?: string; chargeIds: string[]; preview?: boolean; idempotencyKey: string },
    actor: string,
  ) {
    await this.assertGroupCycle(groupId, year);
    if (!this.charges) throw new Error('ChargesService no disponible');
    const beneficiaryId = body.beneficiaryUserId || body.userId;
    const chargeIds = [...new Set(body.chargeIds || [])];
    if (!chargeIds.length) throw new BadRequestException('Elige al menos un valor pendiente');
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      await this.lock(client, groupId, year);
      const duplicate = await client.query<{ id: string }>(
        'SELECT id FROM annual_closeout_payouts WHERE group_id = $1 AND idempotency_key = $2',
        [groupId, body.idempotencyKey],
      );
      if (duplicate.rows.length && !body.preview) {
        await client.query('COMMIT');
        return { id: duplicate.rows[0].id, duplicate: true };
      }
      const closeout = await client.query<{ snapshot: { groupName?: string; members: CloseoutMember[] }; frozen_at: Date }>(
        'SELECT snapshot, frozen_at FROM annual_closeouts WHERE group_id = $1 AND year = $2 AND status = $3',
        [groupId, year, 'frozen'],
      );
      if (!closeout.rows.length) throw new ConflictException('Aprueba primero el cierre anual: el fondo de cada socio nace al aprobar');
      const members = await this.frozenMembers(groupId, closeout.rows[0].snapshot);
      const member = members.find((item) => item.userId === body.userId);
      if (!member) throw new NotFoundException('Socio no incluido en el cierre aprobado');
      const beneficiary = await client.query<{ full_name: string }>(
        `SELECT ${fullNameSql('u')} AS full_name FROM group_members gm JOIN users u ON u.id = gm.user_id
          WHERE gm.group_id = $1 AND gm.user_id = $2`,
        [groupId, beneficiaryId],
      );
      if (!beneficiary.rows.length) throw new NotFoundException('La persona no es socia de este grupo');
      const charges = await this.loadFundCharges(client, groupId, beneficiaryId, chargeIds);
      if (charges.length !== chargeIds.length) {
        throw new BadRequestException('Algún valor ya no está pendiente o no se puede pagar con el fondo (cuotas, agasajo y ahorro extra no)');
      }
      const available = await this.fundAvailableCents(client, groupId, year, member);
      if (available <= 0) throw new ConflictException('Su fondo del cierre ya está vacío');
      const plan = planFundDebit(charges, available);
      if (plan.total <= 0) throw new ConflictException('No hay nada que pagar con esos valores');
      const result = {
        preview: body.preview === true,
        available: money(available / 100),
        owed: plan.owed,
        total: plan.total,
        remainingAfter: money((available - cents(plan.total)) / 100),
        items: plan.items,
        beneficiaryName: beneficiary.rows[0].full_name,
      };
      if (body.preview) {
        await client.query('ROLLBACK');
        return result;
      }
      const paid = await client.query<{ fee: string; interest: string; agasajo: string; extra: string; reward: string; recovery: string }>(
        `SELECT COALESCE(SUM(fee_amount), 0) AS fee, COALESCE(SUM(interest_amount), 0) AS interest,
                COALESCE(SUM(agasajo_amount), 0) AS agasajo, COALESCE(SUM(extra_amount), 0) AS extra,
                COALESCE(SUM(reward_amount), 0) AS reward, COALESCE(SUM(recovery_amount), 0) AS recovery
           FROM annual_closeout_payouts WHERE group_id = $1 AND year = $2 AND user_id = $3 AND reversed_at IS NULL`,
        [groupId, year, body.userId],
      );
      const before = paid.rows[0];
      const split = splitCloseoutPayment(member, {
        fee: Number(before.fee), interest: Number(before.interest), agasajo: Number(before.agasajo),
        extra: Number(before.extra || 0), reward: Number(before.reward || 0), recovery: Number(before.recovery || 0),
      }, plan.total);
      const now = new Date();
      const { voucherId } = await this.charges.applyVoucherWithClient(client, {
        charges: plan.items.map((item) => ({ id: item.id, amount: item.amount, fine: item.fine })),
        notes: JSON.stringify({ closeoutFund: { year, fromUserId: body.userId } }),
        paidAt: now.toISOString(),
        groupId,
        bankName: 'Fondo del cierre',
        originName: member.fullName,
      });
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO annual_closeout_payouts
         (group_id, year, user_id, amount, fee_amount, interest_amount, agasajo_amount, extra_amount, reward_amount, recovery_amount,
          paid_at, method, reference, idempotency_key, created_by, voucher_id, beneficiary_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'fund',$12,$13,$14,$15,$16) RETURNING id`,
        [groupId, year, body.userId, plan.total, split.fee, split.interest, split.agasajo, split.extra, split.reward, split.recovery,
          now, 'Pago de valores pendientes', body.idempotencyKey, actor, voucherId, beneficiaryId],
      );
      await client.query('COMMIT');
      const payoutId = inserted.rows[0].id;
      void this.notifyFundDebit(groupId, year, payoutId).catch((error: Error) =>
        this.logger.error(`Aviso del descuento del fondo falló (${payoutId}): ${error.message}`));
      return { ...result, id: payoutId, voucherId, duplicate: false };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Avisos de un descuento del fondo del cierre: al dueño del fondo (cuánto, de qué y cuánto le
   * queda por recibir) y, si los valores eran de otra persona, a ella («Pago registrado»).
   * Siguen la regla de messaging/recipients.ts. Idempotentes por `receipt_key`: se pueden
   * volver a pedir sin duplicar. No avisa un descuento revertido. Devuelve cuántos salieron.
   */
  async notifyFundDebit(groupId: string, year: number, payoutId: string): Promise<{ queued: number }> {
    if (!this.notifications) return { queued: 0 };
    const res = await this.db.query(
      `SELECT p.user_id, p.beneficiary_user_id, p.amount, p.voucher_id, p.reversed_at, p.method, g.name AS group_name
         FROM annual_closeout_payouts p JOIN savings_groups g ON g.id = p.group_id
        WHERE p.id = $1 AND p.group_id = $2 AND p.year = $3`,
      [payoutId, groupId, year],
    );
    const payout = res.rows[0] as { user_id: string; beneficiary_user_id: string | null; amount: string; voucher_id: string | null; reversed_at: Date | null; method: string; group_name: string } | undefined;
    if (!payout || payout.method !== 'fund') throw new NotFoundException('No es un descuento del fondo del cierre');
    if (payout.reversed_at) throw new ConflictException('Ese descuento se revirtió: no se avisa');
    const itemsRes = await this.db.query(
      `SELECT c.type, c.period, va.amount FROM voucher_allocations va JOIN charges c ON c.id = va.charge_id
        WHERE va.voucher_id = $1 ORDER BY c.due_date, c.period`,
      [payout.voucher_id],
    );
    const items = (itemsRes.rows as Array<{ type: string; period: string; amount: string }>)
      .map((row) => ({ type: row.type, period: row.period, amount: Number(row.amount) }));
    const amount = Number(payout.amount);
    const beneficiaryId = payout.beneficiary_user_id && payout.beneficiary_user_id !== payout.user_id ? payout.beneficiary_user_id : null;
    const names = await this.db.query(`SELECT u.id, ${fullNameSql('u')} AS full_name FROM users u WHERE u.id = ANY($1::uuid[])`,
      [[payout.user_id, ...(beneficiaryId ? [beneficiaryId] : [])]]);
    const nameOf = new Map((names.rows as Array<{ id: string; full_name: string }>).map((row) => [row.id, row.full_name]));

    // Lo que le queda en el fondo hoy (después de este y de cualquier otro descuento o entrega).
    const closeout = await this.db.query(
      'SELECT snapshot FROM annual_closeouts WHERE group_id = $1 AND year = $2 AND status = $3', [groupId, year, 'frozen']);
    const snapshot = (closeout.rows[0] as { snapshot?: NonNullable<SettingRow['snapshot']> } | undefined)?.snapshot;
    const member = snapshot ? (await this.frozenMembers(groupId, snapshot)).find((m) => m.userId === payout.user_id) : undefined;
    const remaining = member ? money(Math.max(0, await this.fundAvailableCents(this.db as unknown as PoolClient, groupId, year, member)) / 100) : 0;

    let queued = 0;
    const send = async (userId: string, role: 'owner' | 'beneficiary', text: (reader: ReturnType<typeof greetingFields>) => string) => {
      for (const reader of await noticeRecipientsFor(this.db, groupId, userId)) {
        const message = text(greetingFields(reader));
        const log = await this.db.query(
          `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
           VALUES ($1, $2, $3, $4, 'custom', $5, $6, 'queued', $7)
           ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
          [groupId, userId, nameOf.get(userId) ?? null, reader.phone,
            role === 'owner' ? 'closeout_fund_debit' : 'closeout_fund_debit_paid', message,
            `fund-debit:${payoutId}:${role}:${reader.phoneKey}`],
        );
        const logId = (log.rows[0] as { id: string } | undefined)?.id;
        if (!logId) continue;
        await this.notifications!.enqueue(reader.phone, message, async () => { }, { logIds: [logId] });
        queued++;
      }
    };
    await send(payout.user_id, 'owner', (reader) => buildCloseoutFundDebitMessage({
      ...reader, groupName: payout.group_name, amount, items,
      forName: beneficiaryId ? nameOf.get(beneficiaryId) ?? 'otro socio' : null, remaining,
    }));
    if (beneficiaryId) {
      const owedRes = await this.db.query(
        `SELECT COALESCE(SUM(GREATEST(c.amount - (COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)), 0)), 0) AS owed
           FROM charges c WHERE c.group_id = $1 AND c.user_id = $2 AND c.status IN ('pending', 'partial')`,
        [groupId, beneficiaryId],
      );
      const stillOwed = money(Number((owedRes.rows[0] as { owed: string }).owed));
      await send(beneficiaryId, 'beneficiary', (reader) => buildSavingsPaymentMemberMessage({
        ...reader, groupName: payout.group_name, payerName: nameOf.get(payout.user_id) ?? 'otro socio',
        amount, items, stillOwed, fromCloseoutFund: true,
      }));
    }
    return { queued };
  }

  /** Los descuentos activos del fondo de un socio, para contarlos en el aviso de la transferencia. */
  private async fundDebitsForMessage(q: { query: DatabaseService['query'] } | PoolClient, groupId: string, year: number, userId: string) {
    const res = await (q as PoolClient).query(
      `SELECT p.amount, NULLIF(p.beneficiary_user_id, p.user_id) AS other_id,
              CASE WHEN p.beneficiary_user_id IS DISTINCT FROM p.user_id THEN b.first_name END AS other_name,
              (SELECT json_agg(json_build_object('type', c.type, 'period', c.period, 'amount', va.amount) ORDER BY c.due_date, c.period)
                 FROM voucher_allocations va JOIN charges c ON c.id = va.charge_id WHERE va.voucher_id = p.voucher_id) AS items
         FROM annual_closeout_payouts p LEFT JOIN users b ON b.id = p.beneficiary_user_id
        WHERE p.group_id = $1 AND p.year = $2 AND p.user_id = $3 AND p.method = 'fund' AND p.reversed_at IS NULL
        ORDER BY p.paid_at`,
      [groupId, year, userId],
    );
    return (res.rows as Array<{ amount: string; other_name: string | null; items: Array<{ type: string; period: string; amount: number | string }> | null }>)
      .map((row) => ({
        amount: Number(row.amount),
        forName: row.other_name,
        items: (row.items || []).map((item) => ({ type: item.type, period: item.period, amount: Number(item.amount) })),
      }));
  }

  async previewPayoutMessage(
    groupId: string,
    year: number,
    body: {
      userId: string;
      amount: number;
      paidAt: string;
      reference: string;
      method?: PayoutMethod;
      /** ¿Irá con comprobante adjunto? Cambia una línea del aviso. */
      hasProof?: boolean;
    },
  ) {
    const closeout = await this.getPreview(groupId, year);
    const member = closeout.members.find((item) => item.userId === body.userId);
    if (!member)
      throw new NotFoundException('Socio no incluido en el cierre anual');
    if (
      !Number.isFinite(body.amount) ||
      cents(body.amount) <= 0 ||
      Math.abs(body.amount * 100 - cents(body.amount)) > 0.001 ||
      cents(body.amount) > cents(member.remaining)
    )
      throw new BadRequestException('Importe fuera del saldo del socio');
    if (body.method !== 'transfer' && !body.reference?.trim())
      throw new BadRequestException('Indica una referencia de entrega');
    const paidAt = new Date(body.paidAt);
    if (Number.isNaN(paidAt.getTime()))
      throw new BadRequestException('Fecha de entrega inválida');
    const previous = closeout.payouts.filter(
      (item) => item.userId === body.userId && !item.reversedAt,
    );
    const split = splitCloseoutPayment(
      member,
      {
        fee: previous.reduce((sum, item) => sum + item.feeAmount, 0),
        interest: previous.reduce((sum, item) => sum + item.interestAmount, 0),
        agasajo: previous.reduce((sum, item) => sum + item.agasajoAmount, 0),
        extra: previous.reduce((sum, item) => sum + item.extraAmount, 0),
        reward: previous.reduce((sum, item) => sum + item.rewardAmount, 0),
        recovery: previous.reduce((sum, item) => sum + item.recoveryAmount, 0),
      },
      body.amount,
    );
    const group = await this.db.query(
      'SELECT name FROM savings_groups WHERE id = $1',
      [groupId],
    );
    // Igual que el envío real: saluda a quien recibirá el aviso (el socio o su jefe).
    const previewRecipient = (await noticeRecipientsFor(this.db, groupId, body.userId))[0];
    const previewReader = previewRecipient
      ? { recipientName: greetingFields(previewRecipient).recipientName, isSoma: previewRecipient.isSoma }
      : {};
    let messageMembers = closeout.members;
    if (closeout.status === 'draft') {
      const [loans, fines] = await Promise.all([
        this.db.query(
          `SELECT user_id, COUNT(*)::int AS loan_count,
                  COALESCE(SUM(original_amount), 0) AS capital
           FROM loans WHERE group_id = $1 AND status IN ('active', 'approved', 'paid')
             AND created_at >= $2 AND created_at < $3
           GROUP BY user_id`,
          [groupId, `${year}-01-01`, `${year + 1}-01-01`],
        ),
        this.db.query(
          `SELECT user_id,
                  COALESCE(SUM(CASE WHEN type = 'fine' THEN amount ELSE COALESCE(fine_amount, 0) END), 0) AS registered,
                  COALESCE(SUM(CASE WHEN type = 'fine' THEN LEAST(amount, COALESCE(paid_amount, 0)) ELSE COALESCE(fine_amount, 0) END), 0) AS paid
           FROM charges WHERE group_id = $1 AND period >= $2 AND period <= $3
           GROUP BY user_id`,
          [groupId, `${year}-01`, `${year}-12`],
        ),
      ]);
      const loansByMember = new Map(
        (loans.rows as { user_id: string; loan_count: number; capital: string }[])
          .map((loan) => [loan.user_id, loan]),
      );
      const finesByMember = new Map(
        (fines.rows as { user_id: string; registered: string; paid: string }[])
          .map((fine) => [fine.user_id, fine]),
      );
      messageMembers = closeout.members.map((item) => ({
        ...item,
        loanCount: Number(loansByMember.get(item.userId)?.loan_count || 0),
        loanCapitalDisbursed: money(Number(loansByMember.get(item.userId)?.capital || 0)),
        finesRegistered: money(Number(finesByMember.get(item.userId)?.registered || 0)),
        finesPaid: money(Number(finesByMember.get(item.userId)?.paid || 0)),
      }));
    }
    return {
      message: buildAnnualCloseoutMessage({
        ...previewReader,
        groupName:
          closeout.groupName || group.rows[0]?.name || 'Grupo de ahorro',
        year,
        member: messageMembers.find((item) => item.userId === body.userId) || member,
        groupMembers: messageMembers,
        fundDebits: closeout.status === 'frozen'
          ? await this.fundDebitsForMessage(this.db, groupId, year, body.userId)
          : [],
        hasProof: body.hasProof !== false,
        amount: body.amount,
        feeAmount: split.fee,
        interestAmount: split.interest,
        agasajoAmount: split.agasajo,
        extraAmount: split.extra,
        rewardAmount: split.reward,
        recoveryAmount: split.recovery,
        paidTotal: money(member.paid + body.amount),
        paidAt,
        reference: (body.reference || '').trim(),
        isDraft: closeout.status === 'draft',
      }),
      breakdown: split,
      remainingAfter: money(member.remaining - body.amount),
    };
  }

  async uploadProof(
    groupId: string,
    year: number,
    body: {
      userId: string;
      fileName: string;
      mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
      contentBase64: string;
    },
    actor: string,
  ) {
    await this.assertGroupCycle(groupId, year);
    const closeout = await this.db.query(
      `SELECT snapshot FROM annual_closeouts WHERE group_id = $1 AND year = $2 AND status = 'frozen'`,
      [groupId, year],
    );
    if (!closeout.rows.length)
      throw new ConflictException('Aprueba primero el cierre anual');
    if (
      !closeout.rows[0].snapshot.members.some(
        (member: CloseoutMember) => member.userId === body.userId,
      )
    )
      throw new NotFoundException('Socio no incluido en el cierre aprobado');
    if (
      !body.contentBase64 ||
      body.contentBase64.length > 7_000_000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(body.contentBase64) ||
      body.contentBase64.length % 4 !== 0
    )
      throw new BadRequestException('Archivo inválido o demasiado grande');
    const content = Buffer.from(body.contentBase64, 'base64');
    if (!content.length || content.length > 5 * 1024 * 1024)
      throw new BadRequestException('El comprobante debe pesar hasta 5 MB');
    const valid =
      body.mimeType === 'application/pdf'
        ? content.subarray(0, 5).toString() === '%PDF-'
        : body.mimeType === 'image/png'
          ? content
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff;
    if (!valid)
      throw new BadRequestException(
        'El contenido no corresponde al tipo de archivo',
      );
    const name =
      body.fileName
        .trim()
        .replace(/[\\/\r\n\x00-\x1f]/g, '_')
        .slice(0, 180) || 'comprobante';
    const result = await this.db.query(
      `INSERT INTO annual_closeout_payout_proofs
       (group_id, year, user_id, file_name, mime_type, file_size, sha256, content, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [
        groupId,
        year,
        body.userId,
        name,
        body.mimeType,
        content.length,
        createHash('sha256').update(content).digest('hex'),
        content,
        actor,
      ],
    );
    return { id: result.rows[0].id, fileName: name, size: content.length };
  }

  async getPayoutProof(groupId: string, year: number, payoutId: string) {
    await this.assertGroupCycle(groupId, year);
    const proof = await this.db.query(
      `SELECT proof.content, proof.mime_type, proof.file_name
       FROM annual_closeout_payout_proofs proof
       JOIN annual_closeout_payouts payout ON payout.id = proof.payout_id
       WHERE payout.group_id = $1 AND payout.year = $2 AND payout.id = $3`,
      [groupId, year, payoutId],
    );
    if (!proof.rows.length)
      throw new NotFoundException('Comprobante no encontrado');
    return proof.rows[0] as {
      content: Buffer;
      mime_type: string;
      file_name: string;
    };
  }

  private enqueuePayoutNotification(
    notice: {
      id: string;
      phone: string;
      message: string;
      payoutId: string;
      attemptId: string;
    },
    proof: {
      content: Buffer | null;
      mime_type: 'image/jpeg' | 'image/png' | 'application/pdf' | null;
      file_name: string | null;
    } | null,
  ) {
    const done = async (success: boolean, error?: string) => {
        await this.db.query(
          `UPDATE notification_logs SET status = $1, error = $2,
         sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END WHERE id = $3`,
          [success ? 'sent' : 'failed', error || null, notice.id, success],
        );
        await this.db.query(
          `UPDATE annual_closeout_delivery_attempts SET status = $1, error = $2, completed_at = NOW() WHERE id = $3`,
          [success ? 'sent' : 'failed', error || null, notice.attemptId],
        );
        if (success) {
          try {
            await this.correctPayoutReversedDuringSend(notice.payoutId);
          } catch (cause) {
            this.logger.error(
              `No se pudo crear la corrección de la entrega ${notice.payoutId}`,
              cause as Error,
            );
          }
        }
    };
    const options = {
      priority: 'high' as const,
      shouldSend: async () => {
        const result = await this.db.query(
          `SELECT 1 FROM annual_closeout_payouts WHERE id = $1 AND reversed_at IS NULL`,
          [notice.payoutId],
        );
        return result.rows.length > 0;
      },
      logIds: [notice.id],
    };
    // Con comprobante, el aviso lo lleva adjunto; sin él («Ya le transferí» sin archivo), solo texto.
    if (proof?.content && proof.mime_type && proof.file_name) {
      void this.notifications?.enqueueMedia(
        notice.phone,
        notice.message,
        { content: proof.content, mimeType: proof.mime_type, fileName: proof.file_name },
        done,
        options,
      );
    } else {
      void this.notifications?.enqueue(notice.phone, notice.message, done, options);
    }
  }

  private async correctPayoutReversedDuringSend(payoutId: string) {
    const result = await this.db.query(
      `SELECT payout.group_id, payout.user_id, payout.year, notice.phone, payout.amount,
              payout.reference, payout.reversal_reason,
              CONCAT_WS(' ', u.second_name, u.second_last_name) || ' - ' || CONCAT_WS(' ', u.first_name, u.middle_name) AS full_name,
              g.name AS group_name
       FROM annual_closeout_payouts payout
       JOIN notification_logs notice ON notice.closeout_payout_id = payout.id
       JOIN savings_groups g ON g.id = payout.group_id
       JOIN users u ON u.id = payout.user_id
       WHERE payout.id = $1 AND payout.reversed_at IS NOT NULL`,
      [payoutId],
    );
    const payout = result.rows[0] as
      | { group_id: string; user_id: string; phone: string | null; full_name: string; group_name: string; year: number; amount: string; reference: string; reversal_reason: string }
      | undefined;
    if (!payout?.phone) return;
    const message = buildAnnualCloseoutCorrectionMessage({
      ...readerForPhone(await noticeRecipientsFor(this.db, payout.group_id, payout.user_id), payout.phone),
      fullName: payout.full_name,
      groupName: payout.group_name,
      year: payout.year,
      amount: Number(payout.amount),
      reference: payout.reference,
      reason: payout.reversal_reason,
    });
    const inserted = await this.db.query(
      `INSERT INTO notification_logs (group_id, phone, category, subtype, message, status, closeout_reversal_payout_id)
       VALUES ($1, $2, 'custom', 'annual_closeout_reversal', $3, 'queued', $4)
       ON CONFLICT (closeout_reversal_payout_id) DO NOTHING RETURNING id`,
      [payout.group_id, payout.phone, message, payoutId],
    );
    if (!inserted.rows.length) return;
    void this.notifications?.enqueue(
      payout.phone,
      message,
      async (success, error) => {
        await this.db.query(
          `UPDATE notification_logs SET status = $1, error = $2,
           sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END WHERE id = $3`,
          [
            success ? 'sent' : 'failed',
            error || null,
            inserted.rows[0].id,
            success,
          ],
        );
      },
      { priority: 'high' },
    );
  }

  async retryPayoutNotification(
    groupId: string,
    year: number,
    payoutId: string,
  ) {
    await this.assertGroupCycle(groupId, year);
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      await this.lock(client, groupId, year);
      const result = await client.query<{
        id: string;
        phone: string;
        user_id: string;
        message: string;
        content: Buffer | null;
        mime_type: 'image/jpeg' | 'image/png' | 'application/pdf' | null;
        file_name: string | null;
      }>(
        `SELECT notice.id, notice.phone, payout.user_id, notice.message, proof.content, proof.mime_type, proof.file_name
         FROM notification_logs notice
         JOIN annual_closeout_payouts payout ON payout.id = notice.closeout_payout_id
         JOIN users ON users.id = payout.user_id
         LEFT JOIN annual_closeout_payout_proofs proof ON proof.payout_id = payout.id
         WHERE payout.group_id = $1 AND payout.year = $2 AND payout.id = $3
           AND payout.reversed_at IS NULL AND notice.status = 'failed' FOR UPDATE OF notice`,
        [groupId, year, payoutId],
      );
      const row = result.rows[0];
      if (!row)
        throw new ConflictException(
          'No existe un aviso fallido para reintentar',
        );
      // Se reintenta al teléfono que HOY recibe los avisos del socio (pudo haberse corregido).
      const notice = { ...row, current_phone: (await noticeRecipientsFor(client, groupId, row.user_id))[0]?.phone || null };
      if (!notice.current_phone)
        throw new ConflictException('Registra un teléfono antes de reintentar');
      await client.query(
        `UPDATE notification_logs SET status = 'queued', phone = $2, error = NULL, created_at = NOW() WHERE id = $1`,
        [notice.id, notice.current_phone],
      );
      const attempt = await client.query<{ id: string }>(
        `INSERT INTO annual_closeout_delivery_attempts (payout_id, phone, status)
         VALUES ($1, $2, 'queued') RETURNING id`,
        [payoutId, notice.current_phone],
      );
      await client.query('COMMIT');
      this.enqueuePayoutNotification(
        {
          ...notice,
          phone: notice.current_phone,
          payoutId,
          attemptId: attempt.rows[0].id,
        },
        notice,
      );
      return { id: payoutId, notificationStatus: 'queued' };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async reversePayout(
    groupId: string,
    year: number,
    payoutId: string,
    reason: string,
    cashRestored: boolean,
    actor: string,
  ) {
    await this.assertGroupCycle(groupId, year);
    if (!reason.trim())
      throw new BadRequestException('Indica el motivo de la reversión');
    if (cashRestored !== true)
      throw new BadRequestException(
        'Confirma que el efectivo no salió o ya regresó al grupo',
      );
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      await this.lock(client, groupId, year);
      const result = await client.query(
        `UPDATE annual_closeout_payouts SET reversed_at = NOW(), reversed_by = $4, reversal_reason = $5
         WHERE id = $1 AND group_id = $2 AND year = $3 AND reversed_at IS NULL RETURNING id, method, voucher_id`,
        [payoutId, groupId, year, actor, reason.trim()],
      );
      if (!result.rows.length)
        throw new NotFoundException('Entrega no encontrada o ya revertida');
      // Un descuento del fondo (docs/fondo-del-cierre.md): se borra el comprobante interno que
      // pagó los cargos, que vuelven a quedar pendientes, y el dinero vuelve al fondo del socio.
      const reversed = result.rows[0] as { method?: string; voucher_id?: string | null };
      if (reversed.method === 'fund' && reversed.voucher_id) {
        if (!this.charges) throw new Error('ChargesService no disponible');
        await this.charges.deleteVoucherWithClient(client, reversed.voucher_id, `Descuento del fondo revertido: ${reason.trim()}`, actor, { fromCloseoutFund: true });
      }
      const original = await client.query<{
        status: string;
        phone: string;
        amount: string;
        reference: string;
        user_id: string;
        full_name: string;
        group_name: string;
      }>(
        `SELECT notice.status, notice.phone, payout.user_id, payout.amount, payout.reference,
                CONCAT_WS(' ', u.second_name, u.second_last_name) || ' - ' || CONCAT_WS(' ', u.first_name, u.middle_name) AS full_name,
                g.name AS group_name
         FROM annual_closeout_payouts payout
         JOIN savings_groups g ON g.id = payout.group_id
         JOIN users u ON u.id = payout.user_id
         LEFT JOIN notification_logs notice ON notice.closeout_payout_id = payout.id
         WHERE payout.id = $1`,
        [payoutId],
      );
      const notice = original.rows[0];
      if (notice?.status === 'queued') {
        await client.query(
          `UPDATE notification_logs SET status = 'failed', error = 'Entrega revertida antes del envío'
           WHERE closeout_payout_id = $1 AND status = 'queued'`,
          [payoutId],
        );
        await client.query(
          `UPDATE annual_closeout_delivery_attempts
           SET status = 'failed', error = 'Entrega revertida antes del envío', completed_at = NOW()
           WHERE payout_id = $1 AND status = 'queued'`,
          [payoutId],
        );
      }
      let correction: { id: string; phone: string; message: string } | null =
        null;
      if (notice?.status === 'sent' && notice.phone) {
        const message = buildAnnualCloseoutCorrectionMessage({
          ...readerForPhone(await noticeRecipientsFor(client, groupId, notice.user_id), notice.phone),
          fullName: notice.full_name,
          groupName: notice.group_name,
          year,
          amount: Number(notice.amount),
          reference: notice.reference,
          reason,
        });
        const log = await client.query<{ id: string }>(
          `INSERT INTO notification_logs (group_id, phone, category, subtype, message, status, closeout_reversal_payout_id)
           VALUES ($1, $2, 'custom', 'annual_closeout_reversal', $3, 'queued', $4) RETURNING id`,
          [groupId, notice.phone, message, payoutId],
        );
        correction = { id: log.rows[0].id, phone: notice.phone, message };
      }
      await client.query('COMMIT');
      if (correction) {
        void this.notifications?.enqueue(
          correction.phone,
          correction.message,
          async (success, error) => {
            await this.db.query(
              `UPDATE notification_logs SET status = $1, error = $2,
             sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END WHERE id = $3`,
              [
                success ? 'sent' : 'failed',
                error || null,
                correction!.id,
                success,
              ],
            );
          },
          { priority: 'high' },
        );
      }
      return { id: payoutId, reversed: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
