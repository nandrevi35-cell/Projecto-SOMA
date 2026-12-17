// Lo apartado puede estar en el banco o en efectivo: el dinero libre cuenta los dos (docs/efectivo.md).
import { cashOpeningSql } from './personal-cash';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { fromCents, toCents } from '../common/money';
import { ecuadorYMD } from '../notifications/fine-utils';
import { PersonalGoalDto, PersonalGoalMovementDto } from './dto/personal.dto';
import { goalPlan } from './personal-goals';
import { rowsOf } from '../capital/group-cash';

interface GoalRow { id: string; name: string; target_amount: string; target_on: string | Date | null; saved: string; movements: unknown[] }
type IdRow = { id: string };

function ecuadorDateKey(now = new Date()): string {
    const ec = ecuadorYMD(now);
    return `${ec.y}-${String(ec.m + 1).padStart(2, '0')}-${String(ec.day).padStart(2, '0')}`;
}

const usd = (cents: number) => new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(cents / 100);

const dateKey = (value: string | Date | null) => (value == null ? null : value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> };

/**
 * Metas de ahorro. Apartar dinero para una meta no lo mueve de la cuenta: sigue en el saldo personal
 * (y sigue ganando interés), solo queda reservado. Por eso nunca se puede apartar más de lo que hay:
 * Σ lo apartado en todas las metas activas ≤ saldo personal de hoy. Lo apartado se recalcula siempre
 * de los movimientos de cada meta; no se guarda.
 */
@Injectable()
export class PersonalGoalsService {
    constructor(private readonly db: DatabaseService) {}

    /** Metas activas con su avance y sus últimos movimientos, más el total apartado. */
    async listForDashboard(userId: string, personalBalance: number) {
        const today = ecuadorDateKey();
        const goals = await this.db.query(`SELECT g.id, g.name, g.target_amount, g.target_on, g.created_at,
                COALESCE(SUM(CASE WHEN m.kind = 'deposit' THEN m.amount ELSE -m.amount END), 0) AS saved,
                COALESCE(json_agg(json_build_object('id', m.id, 'kind', m.kind, 'amount', m.amount, 'moved_on', to_char(m.moved_on, 'YYYY-MM-DD'), 'note', m.note) ORDER BY m.created_at DESC) FILTER (WHERE m.id IS NOT NULL), '[]') AS movements
            FROM personal_goals g LEFT JOIN personal_goal_movements m ON m.goal_id = g.id
            WHERE g.user_id = $1 AND g.status = 'active'
            GROUP BY g.id ORDER BY g.target_on NULLS LAST, g.created_at`, [userId]);
        let savedCents = 0;
        const rows = rowsOf<GoalRow>(goals).map((goal) => {
            savedCents += toCents(goal.saved);
            return {
                id: goal.id,
                name: goal.name,
                target_amount: goal.target_amount,
                target_on: dateKey(goal.target_on),
                movements: goal.movements.slice(0, 6),
                plan: goalPlan({ target: goal.target_amount, saved: goal.saved, targetOn: dateKey(goal.target_on), today }),
            };
        });
        const totalSaved = fromCents(savedCents);
        return { goals: rows, totalSaved, free: fromCents(toCents(personalBalance) - savedCents), shortfall: Math.max(0, fromCents(savedCents - toCents(personalBalance))) };
    }

    async create(userId: string, dto: PersonalGoalDto, actor: string) {
        await this.assertProfile(this.db, userId);
        this.assertTargetDate(dto.targetOn);
        const result = await this.db.query(`INSERT INTO personal_goals (user_id, name, target_amount, target_on, created_by, updated_by)
            VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`, [userId, dto.name.trim(), dto.targetAmount, dto.targetOn || null, actor]);
        return rowsOf<IdRow>(result)[0];
    }

    async update(userId: string, goalId: string, dto: PersonalGoalDto, actor: string) {
        this.assertTargetDate(dto.targetOn);
        const result = await this.db.query(`UPDATE personal_goals SET name = $3, target_amount = $4, target_on = $5, updated_by = $6, updated_at = NOW()
            WHERE id = $1 AND user_id = $2 AND status = 'active' RETURNING id`, [goalId, userId, dto.name.trim(), dto.targetAmount, dto.targetOn || null, actor]);
        if (!result.rowCount) throw new NotFoundException('La meta no existe o ya fue archivada');
        return rowsOf<IdRow>(result)[0];
    }

    /**
     * Aparta o saca dinero de una meta. Bloquea el perfil para que dos aportes simultáneos no aparten
     * entre ambos más de lo que hay.
     */
    async move(userId: string, goalId: string, dto: PersonalGoalMovementDto, actor: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const profile = await client.query(`SELECT p.opening_balance + ${cashOpeningSql('p')} AS opening_balance FROM personal_profiles p WHERE p.user_id = $1 AND p.is_active FOR UPDATE`, [userId]);
            if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
            const goal = await client.query(`SELECT id FROM personal_goals WHERE id = $1 AND user_id = $2 AND status = 'active'`, [goalId, userId]);
            if (!goal.rowCount) throw new NotFoundException('La meta no existe o ya fue archivada');
            const amountCents = toCents(dto.amount);
            const saved = await this.savedCents(client, userId);
            const goalSaved = saved.byGoal.get(goalId) ?? 0;
            if (dto.kind === 'withdrawal') {
                if (amountCents > goalSaved) throw new BadRequestException(`Esta meta solo tiene ${usd(goalSaved)} apartados`);
            } else {
                const balanceCents = await this.personalBalanceCents(client, userId, rowsOf<{ opening_balance: string }>(profile)[0].opening_balance);
                const freeCents = balanceCents - saved.total;
                if (amountCents > freeCents) throw new BadRequestException(`No alcanza: tu dinero libre es ${usd(Math.max(0, freeCents))}. Lo apartado no puede ser más de lo que tienes.`);
            }
            const result = await client.query(`INSERT INTO personal_goal_movements (goal_id, user_id, kind, amount, moved_on, note, created_by)
                VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [goalId, userId, dto.kind, fromCents(amountCents), ecuadorDateKey(), dto.note?.trim() || null, actor]);
            await client.query('COMMIT');
            return rowsOf<IdRow>(result)[0];
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    /** Archiva la meta y libera lo que tenía apartado (queda un retiro registrado). */
    async archive(userId: string, goalId: string, actor: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const goal = await client.query(`SELECT id FROM personal_goals WHERE id = $1 AND user_id = $2 AND status = 'active' FOR UPDATE`, [goalId, userId]);
            if (!goal.rowCount) throw new NotFoundException('La meta no existe o ya fue archivada');
            const saved = await this.savedCents(client, userId);
            const goalSaved = saved.byGoal.get(goalId) ?? 0;
            if (goalSaved > 0) {
                await client.query(`INSERT INTO personal_goal_movements (goal_id, user_id, kind, amount, moved_on, note, created_by)
                    VALUES ($1, $2, 'withdrawal', $3, $4, 'Meta archivada: el dinero queda libre', $5)`, [goalId, userId, fromCents(goalSaved), ecuadorDateKey(), actor]);
            }
            await client.query(`UPDATE personal_goals SET status = 'archived', archived_at = NOW(), archived_by = $3, updated_at = NOW() WHERE id = $1 AND user_id = $2`, [goalId, userId, actor]);
            await client.query('COMMIT');
            return { id: goalId, released: fromCents(goalSaved) };
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    private async assertProfile(db: Queryable, userId: string) {
        const profile = await db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
    }

    private assertTargetDate(targetOn?: string) {
        if (targetOn && targetOn.slice(0, 10) < ecuadorDateKey()) throw new BadRequestException('La fecha de la meta no puede estar en el pasado');
    }

    /** Saldo personal de hoy (mismo cálculo que el resumen: banco + efectivo), en centavos. */
    private async personalBalanceCents(db: Queryable, userId: string, opening: string | number) {
        const total = await db.query(`SELECT COALESCE(SUM(CASE WHEN kind = 'income' THEN amount ELSE -amount END), 0) AS net FROM personal_transactions
            WHERE user_id = $1 AND voided_at IS NULL AND occurred_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date`, [userId]);
        return toCents(opening) + toCents(rowsOf<{ net: string }>(total)[0].net);
    }

    /** Lo apartado por meta activa y el total, en centavos. */
    private async savedCents(db: Queryable, userId: string) {
        const rows = await db.query(`SELECT m.goal_id, SUM(CASE WHEN m.kind = 'deposit' THEN m.amount ELSE -m.amount END) AS saved
            FROM personal_goal_movements m JOIN personal_goals g ON g.id = m.goal_id AND g.status = 'active'
            WHERE m.user_id = $1 GROUP BY m.goal_id`, [userId]);
        const byGoal = new Map<string, number>(rowsOf<{ goal_id: string; saved: string }>(rows).map((row) => [row.goal_id, toCents(row.saved)]));
        return { byGoal, total: [...byGoal.values()].reduce((sum, cents) => sum + cents, 0) };
    }
}
