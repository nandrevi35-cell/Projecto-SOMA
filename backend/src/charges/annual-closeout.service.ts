import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database.service';
import type { PoolClient } from 'pg';
import { ChargesReportsService } from './charges-reports.service';
import {
  CloseoutMember,
  closeoutBalance,
  splitCloseoutPayment,
} from './annual-closeout-calculator';

type AgasajoMode = 'none' | 'all' | 'selected';
type PayoutMethod = 'cash' | 'transfer' | 'other';
type SettingRow = {
  status: 'draft' | 'frozen';
  agasajo_mode: AgasajoMode;
  snapshot: { members: CloseoutMember[] } | null;
  frozen_at: Date | null;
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
  paid_at: Date;
  method: PayoutMethod;
  reference: string;
  reversed_at: Date | null;
  reversal_reason: string | null;
};
const cents = (value: number) => Math.round(value * 100);
const money = (value: number) => Math.round(value * 100) / 100;

@Injectable()
export class AnnualCloseoutService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reports: ChargesReportsService,
  ) {}

  private assertYear(year: number) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100)
      throw new BadRequestException('Año inválido');
  }

  private async assertGroupCycle(groupId: string, year: number) {
    this.assertYear(year);
    await this.reports.assertGroupCycle(groupId, year);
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

  private async outstandingDebts(groupId: string, year: number) {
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
      (result.rows as { user_id: string; outstanding: string }[]).map((row) => [
        row.user_id,
        money(Number(row.outstanding)),
      ]),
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
          ? 'No hay socios activos que cumplan el 65 % para recibir el interés retenido a suspendidos; no se puede preparar un cierre pagadero'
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
        interestRefund: member.payout,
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

  async getPreview(groupId: string, year: number) {
    await this.assertGroupCycle(groupId, year);
    const [setting, selections, payouts] = await Promise.all([
      this.db.query(
        'SELECT * FROM annual_closeouts WHERE group_id = $1 AND year = $2',
        [groupId, year],
      ),
      this.db.query(
        'SELECT user_id FROM annual_closeout_agasajo_members WHERE group_id = $1 AND year = $2',
        [groupId, year],
      ),
      this.db.query(
        `SELECT p.*, u.first_name, u.middle_name, u.second_name, u.second_last_name FROM annual_closeout_payouts p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.group_id = $1 AND p.year = $2 ORDER BY p.paid_at DESC, p.created_at DESC`,
        [groupId, year],
      ),
    ]);
    const row = setting.rows[0] as SettingRow | undefined;
    const mode: AgasajoMode = row?.agasajo_mode || 'none';
    const selectedIds = new Set<string>(
      (selections.rows as { user_id: string }[]).map((item) => item.user_id),
    );
    const base: CloseoutMember[] =
      row?.status === 'frozen'
        ? row.snapshot?.members || []
        : await this.draftMembers(groupId, year, mode, selectedIds);
    const payoutRows = payouts.rows as PayoutRow[];
    const activePayouts = payoutRows.filter((item) => !item.reversed_at);
    const paidByMember = new Map<string, number>();
    for (const item of activePayouts) {
      paidByMember.set(
        item.user_id,
        money((paidByMember.get(item.user_id) || 0) + Number(item.amount)),
      );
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
    const [cash, debts] = await Promise.all([
      this.cashState(groupId),
      this.outstandingDebts(groupId, year),
    ]);
    const membersWithDebt = members.map((member) => ({
      ...member,
      outstandingDebt: debts.get(member.userId) || 0,
    }));
    return {
      groupId,
      year,
      status: row?.status || 'draft',
      mode,
      selectedUserIds: [...selectedIds],
      frozenAt: row?.frozen_at || null,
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
      payouts: payoutRows.map((item) => ({
        id: item.id,
        userId: item.user_id,
        fullName: [
          [item.second_name, item.second_last_name].filter(Boolean).join(' '),
          [item.first_name, item.middle_name].filter(Boolean).join(' '),
        ].filter(Boolean).join(' - '),
        amount: Number(item.amount),
        feeAmount: Number(item.fee_amount),
        interestAmount: Number(item.interest_amount),
        agasajoAmount: Number(item.agasajo_amount),
        paidAt: item.paid_at,
        method: item.method,
        reference: item.reference,
        reversedAt: item.reversed_at,
        reversalReason: item.reversal_reason,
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
      const existing = await client.query<{ status: string }>(
        'SELECT status FROM annual_closeouts WHERE group_id = $1 AND year = $2',
        [groupId, year],
      );
      if (existing.rows[0]?.status === 'frozen')
        throw new ConflictException('El cierre ya fue aprobado');
      const preview = await this.getPreview(groupId, year);
      if (!preview.members.length)
        throw new ConflictException('El grupo no tiene socios para cerrar');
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
            members: preview.members.map(
              ({
                userId,
                fullName,
                status,
                feeRefund,
                interestRefund,
                interestBeforeSuspension,
                suspensionWithheld,
                suspensionRedistribution,
                agasajoRefund,
                agasajoEligible,
              }) => ({
                userId,
                fullName,
                status,
                feeRefund,
                interestRefund,
                interestBeforeSuspension,
                suspensionWithheld,
                suspensionRedistribution,
                agasajoRefund,
                agasajoEligible,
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
    if (!body.reference?.trim())
      throw new BadRequestException('Indica una referencia de entrega');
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
        snapshot: { members: CloseoutMember[] };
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
      const member: CloseoutMember | undefined =
        closeout.rows[0].snapshot.members.find(
          (item: CloseoutMember) => item.userId === body.userId,
        );
      if (!member)
        throw new NotFoundException('Socio no incluido en el cierre aprobado');
      const previous = await client.query<{
        amount: string;
        fee: string;
        interest: string;
        agasajo: string;
      }>(
        `SELECT COALESCE(SUM(amount), 0) AS amount, COALESCE(SUM(fee_amount), 0) AS fee,
                COALESCE(SUM(interest_amount), 0) AS interest, COALESCE(SUM(agasajo_amount), 0) AS agasajo
         FROM annual_closeout_payouts WHERE group_id = $1 AND year = $2 AND user_id = $3 AND reversed_at IS NULL`,
        [groupId, year, body.userId],
      );
      const paid = previous.rows[0];
      if (
        cents(body.amount) >
        cents(
          member.feeRefund +
            member.interestRefund +
            member.agasajoRefund -
            Number(paid.amount),
        )
      ) {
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
        },
        body.amount,
      );
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO annual_closeout_payouts
         (group_id, year, user_id, amount, fee_amount, interest_amount, agasajo_amount, paid_at, method, reference, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [
          groupId,
          year,
          body.userId,
          money(body.amount),
          split.fee,
          split.interest,
          split.agasajo,
          paidAt,
          body.method,
          body.reference.trim(),
          body.idempotencyKey,
          actor,
        ],
      );
      await client.query('COMMIT');
      return { id: inserted.rows[0].id, duplicate: false };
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
         WHERE id = $1 AND group_id = $2 AND year = $3 AND reversed_at IS NULL RETURNING id`,
        [payoutId, groupId, year, actor, reason.trim()],
      );
      if (!result.rows.length)
        throw new NotFoundException('Entrega no encontrada o ya revertida');
      await client.query('COMMIT');
      return { id: payoutId, reversed: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
