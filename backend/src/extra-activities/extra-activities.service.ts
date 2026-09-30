import { groupDueDate } from '../groups/group-config';
import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { ecuadorYMD } from '../notifications/fine-utils';

@Injectable()
export class ExtraActivitiesService {
    constructor(private db: DatabaseService) { }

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

            const groupResult = await client.query('SELECT cycle_year, modules_config FROM savings_groups WHERE id = $1 FOR SHARE', [dto.groupId]);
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
                    `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes)
                     VALUES ($1, $2, 'extra_activity', $3, $4, $5, 'pending', $6)`,
                    [
                        dto.groupId,
                        assignment.memberId,
                        totalDebt.toFixed(2),
                        dueDate,
                        period,
                        `${dto.name} (${assignment.quantity} ${dto.unitLabel} × $${assignment.pricePerUnit.toFixed(2)}) - Actividad ${activityId}`
                    ]
                );
            }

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

    async deleteActivity(activityId: string) {
        // Archive the activity without deleting assignments, charges or payments.
        const result = await this.db.query("UPDATE extra_activities SET status = 'archived', updated_at = NOW() WHERE id = $1 RETURNING id", [activityId]);
        return { success: result.rows.length > 0 };
    }
}
