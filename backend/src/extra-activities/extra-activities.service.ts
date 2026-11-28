import { groupDueDate } from '../groups/group-config';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { ecuadorYMD } from '../notifications/fine-utils';
import { CapitalBooksService } from '../capital/capital-books.service';
import { usesCapitalBooks } from '../capital/capital-funding';
import { roundMoney } from '../common/money';
import { rowsOf } from '../capital/group-cash';

@Injectable()
export class ExtraActivitiesService {
    private readonly capital: CapitalBooksService;

    constructor(private db: DatabaseService, @Optional() capital?: CapitalBooksService) {
        this.capital = capital ?? new CapitalBooksService(db);
    }

    async createActivity(dto: {
        groupId: string;
        name: string;
        unitLabel: string;
        termMonths: number;
        paymentDeadlineDay: number;
        investmentCost: number;
        assignments: { memberId: string; quantity: number; pricePerUnit: number }[];
        simulatedDate?: string;
    }) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');

            const groupResult = await client.query('SELECT cycle_year, capital_books, modules_config FROM savings_groups WHERE id = $1 FOR SHARE', [dto.groupId]);
            const group = groupResult.rows[0];
            if (!group?.modules_config?.extraActivity?.enabled) throw new BadRequestException('El módulo de actividades adicionales está desactivado');
            const ids = dto.assignments.map(assignment => assignment.memberId);
            if (new Set(ids).size !== ids.length) throw new BadRequestException('Un socio no puede repetirse en la actividad');
            const members = await client.query('SELECT user_id, status FROM group_members WHERE group_id = $1 AND user_id = ANY($2::uuid[]) FOR SHARE', [dto.groupId, ids]);
            if (members.rows.length !== ids.length || members.rows.some(member => ['suspended', 'settled'].includes(member.status))) {
                throw new BadRequestException('Los participantes deben ser socios activos del grupo');
            }
            const baseDate = dto.simulatedDate ? new Date(dto.simulatedDate) : new Date();

            const base = ecuadorYMD(baseDate);
            if (base.y !== Number(group.cycle_year) || base.m + dto.termMonths > 11) {
                throw new BadRequestException('El vencimiento de la actividad debe pertenecer al ciclo del grupo');
            }
            // 1. Create the activity
            const activityQuery = `
                INSERT INTO extra_activities (group_id, name, unit_label, term_months, payment_deadline_day, investment_cost, status, created_at)
                VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)
                RETURNING id
            `;
            const activityRes = await client.query(activityQuery, [
                dto.groupId, dto.name, dto.unitLabel, dto.termMonths || 1,
                dto.paymentDeadlineDay, dto.investmentCost, baseDate
            ]);
            const activityId = activityRes.rows[0].id;

            // 2. Create assignments and generate a SINGLE charge per member for the NEXT month
            for (const assignment of dto.assignments) {
                // Insert assignment
                await client.query(
                    `INSERT INTO extra_activity_assignments (activity_id, user_id, quantity, price_per_unit)
                     VALUES ($1, $2, $3, $4)`,
                    [activityId, assignment.memberId, assignment.quantity, assignment.pricePerUnit]
                );

                // Calculate total debt for this member
                const totalDebt = assignment.quantity * assignment.pricePerUnit;

                // Period = first eligible payment month (next month after creation)
                const base = ecuadorYMD(baseDate);
                const firstMonthIndex = base.m + 1;
                const firstYear = base.y + Math.floor(firstMonthIndex / 12);
                const firstMonth0 = firstMonthIndex % 12;
                const period = `${firstYear}-${String(firstMonth0 + 1).padStart(2, '0')}:ea_${activityId.substring(0, 8)}`;

                // Due date = deadline day of the LAST payment month (baseDate + termMonths)
                const termMonths = dto.termMonths || 1;
                const finalMonthIndex = base.m + termMonths;
                const finalYear = base.y + Math.floor(finalMonthIndex / 12);
                const finalMonth0 = finalMonthIndex % 12;
                const dueDate = groupDueDate(finalYear, finalMonth0, dto.paymentDeadlineDay);

                // Single charge for the full amount — visible in each month of the window
                await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes, activity_id)
                     VALUES ($1, $2, 'extra_activity', $3, $4, $5, 'pending', $6, $7)`,
                    [
                        dto.groupId,
                        assignment.memberId,
                        totalDebt.toFixed(2),
                        dueDate,
                        period,
                        `${dto.name} (${assignment.quantity} ${dto.unitLabel} × $${assignment.pricePerUnit.toFixed(2)}) - Actividad ${activityId}`,
                        activityId,
                    ]
                );
            }

            // Grupos con bolsas de capital: la actividad es una inversión del grupo; su costo sale
            // del dinero libre de las bolsas y queda congelado quién lo puso (docs/ahorro-extra.md §2.8).
            const groupRow = group as { capital_books: boolean; modules_config: unknown };
            await this.capital.fundVentureWithClient(client, {
                groupId: dto.groupId,
                capitalBooks: groupRow.capital_books,
                modulesConfig: groupRow.modules_config,
                amount: Number(dto.investmentCost || 0),
                activityId: String(activityId),
            });

            await client.query('COMMIT');
            return { success: true, activityId };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    async getActivitiesByGroup(groupId: string) {
        const activitiesQuery = `
            SELECT ea.*,
                   json_agg(json_build_object(
                       'memberId', eaa.user_id,
                       'quantity', eaa.quantity,
                       'pricePerUnit', eaa.price_per_unit
                   )) as assignments
            FROM extra_activities ea
            LEFT JOIN extra_activity_assignments eaa ON ea.id = eaa.activity_id
            WHERE ea.group_id = $1
            GROUP BY ea.id
            ORDER BY ea.created_at DESC
        `;
        const res = await this.db.query(activitiesQuery, [groupId]);
        return res.rows;
    }

    async updateActivity(activityId: string, dto: {
        groupId: string;
        name: string;
        unitLabel: string;
        termMonths: number;
        paymentDeadlineDay: number;
        investmentCost: number;
        assignments: { memberId: string; quantity: number; pricePerUnit: number }[];
        simulatedDate?: string;
    }) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');

            const result = await client.query('SELECT * FROM extra_activities WHERE id = $1 AND group_id = $2 FOR UPDATE', [activityId, dto.groupId]);
            const activity = result.rows[0];
            if (!activity) throw new BadRequestException('Actividad no encontrada en el grupo');
            const assignments = await client.query('SELECT user_id, quantity, price_per_unit FROM extra_activity_assignments WHERE activity_id = $1 ORDER BY user_id', [activityId]);
            const normalize = (rows: { memberId: string; quantity: number; pricePerUnit: number }[]) =>
                rows.map(row => [row.memberId, Number(row.quantity), Number(row.pricePerUnit)]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
            const current = assignments.rows.map(row => ({ memberId: row.user_id, quantity: row.quantity, pricePerUnit: row.price_per_unit }));
            if (Number(activity.term_months) !== dto.termMonths || Number(activity.payment_deadline_day) !== dto.paymentDeadlineDay ||
                Number(activity.investment_cost) !== dto.investmentCost || JSON.stringify(normalize(current)) !== JSON.stringify(normalize(dto.assignments))) {
                throw new BadRequestException('La actividad ya tiene cargos registrados. Sus montos, participantes y vencimientos no se pueden reemplazar');
            }
            await client.query('UPDATE extra_activities SET name = $1, unit_label = $2, updated_at = NOW() WHERE id = $3', [dto.name, dto.unitLabel, activityId]);

            await client.query('COMMIT');
            return { success: true, activityId };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // ── Ventas a personas de fuera del grupo (docs/ahorro-extra.md §2.8) ─────────────
    // Entran a caja como venta de la actividad (group-cash.ts) y se reparten como lo cobrado a
    // los socios: primero capital, después ganancia. Se revierten, nunca se borran.

    async listExternalSales(activityId: string) {
        const res = await this.db.query(
            `SELECT id, amount::float AS amount, sold_at, buyer_note, reference, created_by, created_at,
                    reversed_at, reversed_reason, reversed_by
             FROM extra_activity_sales WHERE activity_id = $1 ORDER BY sold_at DESC, created_at DESC`,
            [activityId],
        );
        return rowsOf<{
            id: string; amount: number; sold_at: Date; buyer_note: string | null; reference: string | null; created_by: string | null;
            created_at: Date; reversed_at: Date | null; reversed_reason: string | null; reversed_by: string | null;
        }>(res);
    }

    async registerExternalSale(activityId: string, dto: {
        amount: number; soldAt?: string; buyerNote?: string; reference?: string; idempotencyKey?: string;
    }, actor: string) {
        const amount = roundMoney(dto.amount);
        if (!(amount > 0)) throw new BadRequestException('El monto de la venta debe ser mayor a 0');
        const soldAt = dto.soldAt ? new Date(dto.soldAt) : new Date();
        if (Number.isNaN(soldAt.getTime())) throw new BadRequestException('Fecha de venta inválida');
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');
            const activityRes = await client.query(
                `SELECT ea.id, ea.group_id, ea.status, g.capital_books
                 FROM extra_activities ea JOIN savings_groups g ON g.id = ea.group_id
                 WHERE ea.id = $1 FOR UPDATE OF ea`,
                [activityId],
            );
            const [activity] = rowsOf<{ id: string; group_id: string; status: string; capital_books: boolean }>(activityRes);
            if (!activity) throw new NotFoundException('Actividad no encontrada');
            if (activity.status === 'archived') throw new BadRequestException('La actividad está archivada');
            if (dto.idempotencyKey) {
                const existing = await client.query('SELECT id, activity_id FROM extra_activity_sales WHERE idempotency_key = $1', [dto.idempotencyKey]);
                const [prior] = rowsOf<{ id: string; activity_id: string }>(existing);
                if (prior) {
                    if (prior.activity_id !== activityId) throw new ConflictException('Clave de idempotencia ya usada');
                    await client.query('COMMIT');
                    return { success: true, saleId: prior.id, duplicate: true };
                }
            }
            if (usesCapitalBooks(activity.capital_books)) await this.capital.lockGroup(client, activity.group_id);
            const res = await client.query(
                `INSERT INTO extra_activity_sales (activity_id, group_id, amount, sold_at, buyer_note, reference, idempotency_key, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
                [activityId, activity.group_id, amount.toFixed(2), soldAt, dto.buyerNote?.trim() || null,
                    dto.reference?.trim() || null, dto.idempotencyKey || null, actor],
            );
            await client.query('COMMIT');
            return { success: true, saleId: rowsOf<{ id: string }>(res)[0].id };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    async reverseExternalSale(activityId: string, saleId: string, reason: string, actor: string) {
        const cleanReason = (reason || '').trim();
        if (!cleanReason) throw new BadRequestException('Indica el motivo de la reversión');
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');
            const saleRes = await client.query(
                'SELECT id, group_id, reversed_at FROM extra_activity_sales WHERE id = $1 AND activity_id = $2 FOR UPDATE',
                [saleId, activityId],
            );
            const [sale] = rowsOf<{ id: string; group_id: string; reversed_at: Date | null }>(saleRes);
            if (!sale) throw new NotFoundException('Venta no encontrada');
            if (sale.reversed_at) throw new ConflictException('Esta venta ya fue revertida');
            await this.capital.lockGroup(client, sale.group_id);
            await client.query(
                `UPDATE extra_activity_sales SET reversed_at = NOW(), reversed_reason = $1, reversed_by = $2 WHERE id = $3`,
                [cleanReason.slice(0, 300), actor, saleId],
            );
            await client.query('COMMIT');
            return { success: true };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    async deleteActivity(activityId: string) {
        // Archive the activity without deleting assignments, charges or payments.
        const result = await this.db.query("UPDATE extra_activities SET status = 'archived', updated_at = NOW() WHERE id = $1 RETURNING id", [activityId]);
        return { success: result.rows.length > 0 };
    }
}
