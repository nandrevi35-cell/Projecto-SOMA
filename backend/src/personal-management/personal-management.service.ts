import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { CreateCategoryDto, CreateObligationDto, CreatePersonalLoanDto, CreatePersonalLoanPaymentDto, CreateProfileDto, CreateTransactionDto } from './dto/personal.dto';
import { CreateRecurrenceDto, LinkGroupDto } from './dto/personal.dto';
import { ChargesReportsService } from '../charges/charges-reports.service';

const DEFAULT_CATEGORIES = [
    ['income', 'Sueldo', '#059669'], ['income', 'Ingreso adicional', '#0284c7'],
    ['expense', 'Hogar', '#f59e0b'], ['expense', 'Alimentación', '#ef4444'],
    ['expense', 'Transporte', '#8b5cf6'], ['expense', 'Servicios', '#0ea5e9'], ['expense', 'Otros', '#64748b'],
];

@Injectable()
export class PersonalManagementService {
    constructor(private readonly db: DatabaseService, private readonly reports: ChargesReportsService) {}

    async listProfiles() {
        const result = await this.db.query(`
            SELECT u.id, u.first_name, u.second_name AS last_name, u.second_last_name, u.telefono, p.opening_balance, p.opening_balance_date,
              p.created_at, COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount ELSE -t.amount END), 0) + p.opening_balance AS balance
            FROM personal_profiles p JOIN users u ON u.id = p.user_id
            LEFT JOIN personal_transactions t ON t.user_id = p.user_id AND t.voided_at IS NULL
            WHERE p.is_active = true
            GROUP BY u.id, u.first_name, u.second_name, u.second_last_name, u.telefono, p.user_id, p.opening_balance, p.opening_balance_date, p.created_at
            ORDER BY u.first_name, u.second_name`);
        return result.rows;
    }

    async createProfile(userId: string, dto: CreateProfileDto) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const user = await client.query('SELECT id FROM users WHERE id = $1', [userId]);
            if (!user.rowCount) throw new NotFoundException('Usuario no encontrado');
            const profile = await client.query(`INSERT INTO personal_profiles (user_id, opening_balance, opening_balance_date)
                VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET is_active = true, updated_at = NOW()
                RETURNING *`, [userId, dto.openingBalance, dto.openingBalanceDate]);
            for (const [kind, name, color] of DEFAULT_CATEGORIES) {
                await client.query(`INSERT INTO personal_categories (user_id, kind, name, color) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, kind, name) DO NOTHING`, [userId, kind, name, color]);
            }
            await client.query('COMMIT');
            return profile.rows[0];
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    async getDashboard(userId: string, month?: string) {
        const period = month && /^\d{4}-\d{2}$/.test(month) ? month : new Date().toISOString().slice(0, 7);
        const profile = await this.db.query(`SELECT p.*, u.first_name, u.second_name AS last_name, u.second_last_name, u.telefono FROM personal_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1 AND p.is_active`, [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        const [summary, transactions, categories, linked, recurrences, obligations, loans, descriptions] = await Promise.all([
            this.db.query(`SELECT COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount ELSE 0 END), 0) AS income, COALESCE(SUM(CASE WHEN t.kind = 'expense' AND NOT EXISTS (SELECT 1 FROM personal_loans l WHERE l.loan_transaction_id = t.id) THEN t.amount ELSE 0 END), 0) AS expense, COALESCE(SUM(CASE WHEN t.kind = 'expense' AND EXISTS (SELECT 1 FROM personal_loans l WHERE l.loan_transaction_id = t.id) THEN t.amount ELSE 0 END), 0) AS loaned, COALESCE(SUM(CASE WHEN t.kind = 'income' AND EXISTS (SELECT 1 FROM personal_loan_payments lp WHERE lp.transaction_id = t.id) THEN t.amount ELSE 0 END), 0) AS loan_recovered, (SELECT COALESCE(SUM(o.amount), 0) FROM personal_obligations o WHERE o.user_id = $1 AND o.is_active AND to_char(o.due_on, 'YYYY-MM') = $2 AND o.kind = 'expense') AS pending_expenses FROM personal_transactions t WHERE t.user_id = $1 AND t.voided_at IS NULL AND to_char(t.occurred_on, 'YYYY-MM') = $2`, [userId, period]),
            this.db.query(`SELECT t.*, c.name AS category_name, c.color AS category_color, l.id AS loan_id, lp.loan_id AS repayment_loan_id FROM personal_transactions t LEFT JOIN personal_categories c ON c.id = t.category_id LEFT JOIN personal_loans l ON l.loan_transaction_id = t.id LEFT JOIN personal_loan_payments lp ON lp.transaction_id = t.id WHERE t.user_id = $1 AND t.voided_at IS NULL AND to_char(t.occurred_on, 'YYYY-MM') = $2 ORDER BY t.occurred_on DESC, t.created_at DESC`, [userId, period]),
            this.db.query(`SELECT * FROM personal_categories WHERE user_id = $1 ORDER BY kind, name`, [userId]),
            this.db.query(`SELECT g.id, g.name, l.created_at FROM personal_group_links l JOIN savings_groups g ON g.id = l.group_id WHERE l.user_id = $1 ORDER BY g.name`, [userId]),
            this.db.query(`SELECT r.*, c.name AS category_name FROM personal_recurrences r LEFT JOIN personal_categories c ON c.id = r.category_id WHERE r.user_id = $1 AND r.is_active ORDER BY r.description, r.start_on`, [userId]),
            this.db.query(`SELECT o.*, c.name AS category_name, (o.due_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date AND (o.remind_after IS NULL OR o.remind_after <= NOW())) AS reminder_due FROM personal_obligations o LEFT JOIN personal_categories c ON c.id = o.category_id WHERE o.user_id = $1 AND o.is_active ORDER BY o.due_on, lower(o.description), o.description`, [userId]),
            this.db.query(`SELECT l.*, ((EXTRACT(DAY FROM (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date) IN (10,20) OR (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date = (date_trunc('month', (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date) + INTERVAL '1 month - 1 day')::date) AND (l.reminder_on IS NULL OR l.reminder_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date)) AS reminder_due, COALESCE(json_agg(json_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'notes', p.notes) ORDER BY p.paid_on DESC) FILTER (WHERE p.id IS NOT NULL), '[]') AS payments FROM personal_loans l LEFT JOIN personal_loan_payments p ON p.loan_id = l.id WHERE l.user_id = $1 AND l.status = 'active' GROUP BY l.id ORDER BY l.reminder_on NULLS LAST, l.lent_on`, [userId]),
            this.db.query(`SELECT description FROM (SELECT description FROM personal_transactions WHERE user_id = $1 UNION SELECT description FROM personal_recurrences WHERE user_id = $1 UNION SELECT description FROM personal_obligations WHERE user_id = $1) d ORDER BY lower(description), description`, [userId]),
        ]);
        const total = await this.db.query(`SELECT COALESCE(SUM(CASE WHEN kind = 'income' THEN amount ELSE -amount END), 0) AS net FROM personal_transactions WHERE user_id = $1 AND voided_at IS NULL`, [userId]);
        const linkedGroups = await Promise.all(linked.rows.map(async (group) => {
            const metrics = await this.reports.getMonthlyMetrics(group.id, period);
            // El panel de Reportes etiqueta como "Capital disponible" al efectivo físico
            // (recaudado - prestado - actividades + movimientos). `availableLiquidity`
            // también suma el saldo pendiente de préstamos y representa patrimonio,
            // por lo que no debe incorporarse como dinero disponible del administrador.
            return { ...group, capital_available: metrics.global.physicalCash };
        }));
        const personalBalance = Number(profile.rows[0].opening_balance) + Number(total.rows[0].net);
        const linkedCapital = linkedGroups.reduce((sum, group) => sum + Number(group.capital_available || 0), 0);
        return { profile: profile.rows[0], month: period, summary: { ...summary.rows[0], personal_balance: personalBalance, linked_capital: linkedCapital, balance: personalBalance + linkedCapital }, transactions: transactions.rows, categories: categories.rows, linked_groups: linkedGroups, recurrences: recurrences.rows, obligations: obligations.rows, loans: loans.rows, descriptions: descriptions.rows.map(row => row.description) };
    }

    async createTransaction(userId: string, dto: CreateTransactionDto, actor: string) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        if (dto.categoryId) {
            const category = await this.db.query('SELECT 1 FROM personal_categories WHERE id = $1 AND user_id = $2 AND kind = $3', [dto.categoryId, userId, dto.kind]);
            if (!category.rowCount) throw new BadRequestException('La categoría no corresponde a este usuario o tipo de movimiento');
        }
        const result = await this.db.query(`INSERT INTO personal_transactions (user_id, category_id, kind, amount, occurred_on, description, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [userId, dto.categoryId || null, dto.kind, dto.amount, dto.occurredOn, dto.description.trim(), dto.notes?.trim() || null, actor]);
        return result.rows[0];
    }

    async createCategory(userId: string, dto: CreateCategoryDto) {
        const result = await this.db.query(`INSERT INTO personal_categories (user_id, kind, name, color) VALUES ($1,$2,$3,$4) RETURNING *`, [userId, dto.kind, dto.name.trim(), dto.color || '#64748b']);
        return result.rows[0];
    }

    async createRecurrence(userId: string, dto: CreateRecurrenceDto, actor: string) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        if (dto.frequency === 'weekly' && dto.dayOfWeek === undefined) throw new BadRequestException('Selecciona el día de la semana');
        if (dto.frequency !== 'weekly' && dto.dayOfMonth === undefined) throw new BadRequestException('Selecciona el día del mes');
        if (dto.categoryId) {
            const category = await this.db.query('SELECT 1 FROM personal_categories WHERE id = $1 AND user_id = $2 AND kind = $3', [dto.categoryId, userId, dto.kind]);
            if (!category.rowCount) throw new BadRequestException('La categoría no corresponde a este usuario o tipo de movimiento');
        }
        const result = await this.db.query(`INSERT INTO personal_recurrences (user_id, category_id, kind, frequency, amount, description, start_on, day_of_month, day_of_week, end_on, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [userId, dto.categoryId || null, dto.kind, dto.frequency, dto.amount, dto.description.trim(), dto.startOn, dto.frequency === 'weekly' ? null : dto.dayOfMonth, dto.frequency === 'weekly' ? dto.dayOfWeek : null, dto.endOn || null, actor]);
        return result.rows[0];
    }

    async createObligation(userId: string, dto: CreateObligationDto, actor: string) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        if (dto.frequency === 'weekly' && dto.dayOfWeek === undefined) throw new BadRequestException('Selecciona el día de la semana');
        if (['monthly', 'yearly'].includes(dto.frequency) && dto.dayOfMonth === undefined) throw new BadRequestException('Selecciona el día del mes');
        if (dto.categoryId) {
            const category = await this.db.query('SELECT 1 FROM personal_categories WHERE id = $1 AND user_id = $2 AND kind = $3', [dto.categoryId, userId, dto.kind]);
            if (!category.rowCount) throw new BadRequestException('La categoría no corresponde a este usuario o tipo de movimiento');
        }
        const result = await this.db.query(`INSERT INTO personal_obligations (user_id, category_id, kind, frequency, amount, description, due_on, day_of_month, day_of_week, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [userId, dto.categoryId || null, dto.kind, dto.frequency, dto.amount, dto.description.trim(), dto.dueOn, ['monthly', 'yearly'].includes(dto.frequency) ? dto.dayOfMonth : null, dto.frequency === 'weekly' ? dto.dayOfWeek : null, actor]);
        return result.rows[0];
    }

    async confirmObligation(userId: string, obligationId: string, actor: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const row = await client.query('SELECT * FROM personal_obligations WHERE id = $1 AND user_id = $2 AND is_active FOR UPDATE', [obligationId, userId]);
            if (!row.rowCount) throw new NotFoundException('Pendiente no encontrado');
            const o = row.rows[0];
            const tx = await client.query(`INSERT INTO personal_transactions (user_id, category_id, kind, amount, occurred_on, description, notes, created_by) VALUES ($1,$2,$3,$4,CURRENT_DATE,$5,$6,$7) RETURNING id`, [userId, o.category_id, o.kind, o.amount, o.description, `Pago confirmado (${o.due_on})`, actor]);
            await client.query(`INSERT INTO personal_obligation_payments (obligation_id, transaction_id, due_on, amount) VALUES ($1,$2,$3,$4)`, [o.id, tx.rows[0].id, o.due_on, o.amount]);
            if (o.frequency === 'one_time') await client.query('UPDATE personal_obligations SET is_active = false, updated_at = NOW() WHERE id = $1', [o.id]);
            else await client.query(`UPDATE personal_obligations SET due_on = CASE WHEN frequency = 'weekly' THEN due_on + INTERVAL '7 days' WHEN frequency = 'monthly' THEN (due_on + INTERVAL '1 month')::date ELSE (due_on + INTERVAL '1 year')::date END, remind_after = NULL, updated_at = NOW() WHERE id = $1`, [o.id]);
            await client.query('COMMIT');
            return { success: true };
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    async postponeObligation(userId: string, obligationId: string, days: number) {
        const result = await this.db.query(`UPDATE personal_obligations SET remind_after = NOW() + ($3::int * INTERVAL '1 day'), updated_at = NOW() WHERE id = $1 AND user_id = $2 AND is_active RETURNING id, remind_after`, [obligationId, userId, days]);
        if (!result.rowCount) throw new NotFoundException('Pendiente no encontrado');
        return result.rows[0];
    }

    async createPersonalLoan(userId: string, dto: CreatePersonalLoanDto, actor: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const profile = await client.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
            if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
            const label = `Préstamo a ${dto.borrowerName.trim()}${dto.description?.trim() ? `: ${dto.description.trim()}` : ''}`;
            const transaction = await client.query(`INSERT INTO personal_transactions (user_id, kind, amount, occurred_on, description, notes, created_by) VALUES ($1,'expense',$2,$3,$4,'Capital prestado personalmente',$5) RETURNING id`, [userId, dto.amount, dto.lentOn, label, actor]);
            const loan = await client.query(`INSERT INTO personal_loans (user_id, borrower_name, description, original_amount, outstanding_amount, lent_on, reminder_on, loan_transaction_id, created_by) VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8) RETURNING *`, [userId, dto.borrowerName.trim(), dto.description?.trim() || null, dto.amount, dto.lentOn, dto.reminderOn || null, transaction.rows[0].id, actor]);
            await client.query('COMMIT'); return loan.rows[0];
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    async createPersonalLoanPayment(userId: string, loanId: string, dto: CreatePersonalLoanPaymentDto, actor: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const found = await client.query('SELECT * FROM personal_loans WHERE id = $1 AND user_id = $2 AND status = \'active\' FOR UPDATE', [loanId, userId]);
            if (!found.rowCount) throw new NotFoundException('Préstamo pendiente no encontrado');
            const loan = found.rows[0];
            const amount = Math.round(Number(dto.amount) * 100) / 100;
            const outstanding = Math.round(Number(loan.outstanding_amount) * 100) / 100;
            if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Ingresa un abono válido');
            if (amount > outstanding) throw new BadRequestException('El abono supera el saldo pendiente');
            const transaction = await client.query(`INSERT INTO personal_transactions (user_id, kind, amount, occurred_on, description, notes, created_by) VALUES ($1,'income',$2,$3,$4,$5,$6) RETURNING id`, [userId, amount, dto.paidOn, `Abono de ${loan.borrower_name}`, dto.notes?.trim() || null, actor]);
            await client.query(`INSERT INTO personal_loan_payments (loan_id, transaction_id, amount, paid_on, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6)`, [loanId, transaction.rows[0].id, amount, dto.paidOn, dto.notes?.trim() || null, actor]);
            const remaining = Math.round((outstanding - amount) * 100) / 100;
            // El cast explícito evita que PostgreSQL intente inferir $2 a la vez como
            // numeric (outstanding_amount) e integer (comparación con 0), que hacía
            // fallar todos los abonos y revertía la transacción completa.
            const updated = await client.query(`UPDATE personal_loans SET outstanding_amount = $2::numeric, status = CASE WHEN $2::numeric = 0::numeric THEN 'paid' ELSE 'active' END, updated_at = NOW() WHERE id = $1 RETURNING outstanding_amount, status`, [loanId, remaining]);
            await client.query('COMMIT');
            return { success: true, outstanding_amount: Number(updated.rows[0].outstanding_amount), status: updated.rows[0].status };
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    async postponePersonalLoan(userId: string, loanId: string, days: number) {
        const result = await this.db.query(`UPDATE personal_loans SET reminder_on = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date + $3::int, updated_at = NOW() WHERE id = $1 AND user_id = $2 AND status = 'active' RETURNING id, reminder_on`, [loanId, userId, days]);
        if (!result.rowCount) throw new NotFoundException('Préstamo pendiente no encontrado');
        return result.rows[0];
    }

    async listGroups(userId: string) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        const result = await this.db.query(`SELECT g.id, g.name, EXISTS(SELECT 1 FROM personal_group_links l WHERE l.user_id = $1 AND l.group_id = g.id) AS linked FROM savings_groups g ORDER BY g.name`, [userId]);
        return result.rows;
    }

    async linkGroup(userId: string, dto: LinkGroupDto) {
        const result = await this.db.query(`INSERT INTO personal_group_links (user_id, group_id) SELECT $1, g.id FROM savings_groups g JOIN personal_profiles p ON p.user_id = $1 WHERE g.id = $2 AND p.is_active ON CONFLICT (user_id, group_id) DO NOTHING RETURNING user_id, group_id`, [userId, dto.groupId]);
        if (!result.rowCount) throw new BadRequestException('El grupo no existe o la gestión personal no está activa');
        return { success: true };
    }

    async unlinkGroup(userId: string, groupId: string) {
        const result = await this.db.query('DELETE FROM personal_group_links WHERE user_id = $1 AND group_id = $2 RETURNING group_id', [userId, groupId]);
        if (!result.rowCount) throw new NotFoundException('Vinculación no encontrada');
        return { success: true };
    }

    async removeProfile(userId: string) {
        const result = await this.db.query('UPDATE personal_profiles SET is_active = false, updated_at = NOW() WHERE user_id = $1 AND is_active RETURNING user_id', [userId]);
        if (!result.rowCount) throw new NotFoundException('Gestión personal no encontrada');
        return { success: true };
    }
}
