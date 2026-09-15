import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { ecuadorEndOfDayUTC, ecuadorYMD } from '../notifications/fine-utils';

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

            const baseDate = dto.simulatedDate ? new Date(dto.simulatedDate) : new Date();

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
                const dueDate = ecuadorEndOfDayUTC(finalYear, finalMonth0, dto.paymentDeadlineDay);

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

            // 1. Update activity fields
            await client.query(
                `UPDATE extra_activities
                 SET name = $1, unit_label = $2, term_months = $3,
                     payment_deadline_day = $4, investment_cost = $5, updated_at = NOW()
                 WHERE id = $6`,
                [dto.name, dto.unitLabel, dto.termMonths || 1,
                dto.paymentDeadlineDay, dto.investmentCost, activityId]
            );

            // 2. Get the original created_at to recalculate due dates
            const actRes = await client.query('SELECT created_at FROM extra_activities WHERE id = $1', [activityId]);
            const baseDate = actRes.rows[0]?.created_at || new Date();

            // 3. Delete old assignments
            await client.query('DELETE FROM extra_activity_assignments WHERE activity_id = $1', [activityId]);

            // 4. Delete old pending charges for this activity
            await client.query(
                `DELETE FROM charges WHERE type = 'extra_activity' AND notes LIKE $1 AND status = 'pending'`,
                [`%${activityId}%`]
            );

            // 5. Re-create assignments and charges
            for (const assignment of dto.assignments) {
                await client.query(
                    `INSERT INTO extra_activity_assignments (activity_id, user_id, quantity, price_per_unit)
                     VALUES ($1, $2, $3, $4)`,
                    [activityId, assignment.memberId, assignment.quantity, assignment.pricePerUnit]
                );

                const totalDebt = assignment.quantity * assignment.pricePerUnit;

                // Period = first eligible payment month (next month after creation)
                const base = ecuadorYMD(new Date(baseDate));
                const firstMonthIndex = base.m + 1;
                const firstYear = base.y + Math.floor(firstMonthIndex / 12);
                const firstMonth0 = firstMonthIndex % 12;
                const period = `${firstYear}-${String(firstMonth0 + 1).padStart(2, '0')}:ea_${activityId.substring(0, 8)}`;

                // Due date = deadline day of the LAST payment month
                const termMonths = dto.termMonths || 1;
                const finalMonthIndex = base.m + termMonths;
                const finalYear = base.y + Math.floor(finalMonthIndex / 12);
                const finalMonth0 = finalMonthIndex % 12;
                const dueDate = ecuadorEndOfDayUTC(finalYear, finalMonth0, dto.paymentDeadlineDay);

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

    async deleteActivity(activityId: string) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');

            // Delete associated pending charges
            await client.query(
                `DELETE FROM charges WHERE type = 'extra_activity' AND notes LIKE $1 AND status = 'pending'`,
                [`%${activityId}%`]
            );

            // Delete assignments
            await client.query(
                `DELETE FROM extra_activity_assignments WHERE activity_id = $1`,
                [activityId]
            );

            // Delete activity
            const res = await client.query(
                `DELETE FROM extra_activities WHERE id = $1 RETURNING id`,
                [activityId]
            );

            await client.query('COMMIT');
            return { success: res.rows.length > 0 };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }
}
