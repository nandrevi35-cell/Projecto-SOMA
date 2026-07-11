import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { computeLoanSplit } from '../charges/loan-math';

@Injectable()
export class LoansService {
    constructor(private db: DatabaseService) { }

    async createLoan(dto: { groupId: string, userId: string, amount: number, interestRate: number, termMonths: number, notes?: string, simulatedDate?: string }) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');

            // Use simulated date if provided, otherwise fall back to NOW()
            const baseDate = dto.simulatedDate ? new Date(dto.simulatedDate) : new Date();

            // 1. Create Loan (Active by default) — use simulated date for created_at
            const loanQuery = `
                INSERT INTO loans (group_id, user_id, amount, original_amount, interest_rate, term_months, status, notes, created_at)
                VALUES ($1, $2, $3, $3, $4, $5, 'active', $6, $7)
                RETURNING id, created_at
            `;
            const loanRes = await client.query(loanQuery, [dto.groupId, dto.userId, dto.amount, dto.interestRate, dto.termMonths || 1, dto.notes || '', baseDate]);
            const loanId = loanRes.rows[0].id;

            // 2. Generate Installment Charges (Cuotas)
            // Logic: Payments start next month from the simulated date
            // Capital e interés como cargos independientes (type='loan_capital'/
            // 'loan_interest') -- ver plan "Valores Independientes". Antes era un solo
            // cargo 'loan_payment' con capital+interés combinados; los préstamos ya
            // existentes conservan ese formato (los reportes siguen soportando ambos).
            // Fórmula única: ver loan-math.ts computeLoanSplit
            const { capitalPerMonth, interestPerMonth } = computeLoanSplit({
                amount: dto.amount, interest_rate: dto.interestRate, term_months: dto.termMonths,
            });

            for (let i = 1; i <= dto.termMonths; i++) {
                const paymentDate = new Date(baseDate);
                paymentDate.setMonth(paymentDate.getMonth() + i); // Next month from simulated date

                const year = paymentDate.getFullYear();
                const month = String(paymentDate.getMonth() + 1).padStart(2, '0');
                const period = `${year}-${month}`;

                // Set due date to 15th of that month, end of day to avoid timezone shift issues
                const dueDate = new Date(year, paymentDate.getMonth(), 15);
                dueDate.setHours(23, 59, 59, 999);

                // Mismo formato de notes que antes ("Préstamo <id>") -- varias queries y
                // el frontend identifican a qué préstamo pertenece un cargo parseando este
                // texto (c.notes LIKE '%'||loan.id||'%').
                const chargeQuery = `
                    INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes, loan_id)
                    VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8)
                    ON CONFLICT (group_id, user_id, period, type)
                    DO UPDATE SET amount = charges.amount + EXCLUDED.amount,
                                  notes = charges.notes || ' | ' || EXCLUDED.notes,
                                  loan_id = EXCLUDED.loan_id,
                                  updated_at = NOW()
                `;

                await client.query(chargeQuery, [
                    dto.groupId, dto.userId, 'loan_capital', capitalPerMonth.toFixed(2), dueDate, period,
                    `Capital ${i}/${dto.termMonths} - Préstamo ${loanId}`, loanId
                ]);
                await client.query(chargeQuery, [
                    dto.groupId, dto.userId, 'loan_interest', interestPerMonth.toFixed(2), dueDate, period,
                    `Interés ${i}/${dto.termMonths} - Préstamo ${loanId}`, loanId
                ]);
            }

            await client.query('COMMIT');
            return { success: true, loanId };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    async getLoansByGroup(groupId: string) {
        const query = `
            SELECT 
                -- Si todas las cuotas de este préstamo están pagadas, forzamos status = 'paid'
                CASE 
                    WHEN NOT EXISTS (
                        SELECT 1 
                        FROM charges c
                        WHERE c.loan_id = l.id
                          AND c.status <> 'paid'
                    ) 
                    THEN 'paid'
                    ELSE l.status
                END AS status,
                l.id,
                l.group_id,
                l.user_id,
                l.amount,
                l.original_amount,
                l.interest_rate,
                l.term_months,
                l.notes,
                l.created_at,
                l.updated_at,
                TRIM(CONCAT(u.first_name, ' ', u.middle_name, ' ', u.second_name, ' ', u.second_last_name)) as member_name
            FROM loans l
            JOIN users u ON l.user_id = u.id
            WHERE l.group_id = $1
            ORDER BY l.created_at DESC
        `;
        const res = await this.db.query(query, [groupId]);
        return res.rows;
    }

    async updateLoanStatus(loanId: string, status: 'approved' | 'active' | 'rejected' | 'paid') {
        const query = `
            UPDATE loans 
            SET status = $1, updated_at = NOW() 
            WHERE id = $2 
            RETURNING id
        `;
        const res = await this.db.query(query, [status, loanId]);
        return { success: res.rows.length > 0 };
    }

    async deleteLoan(loanId: string) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');

            // 1. Delete associated loan_payment charges (identified by notes containing loanId)
            await client.query(
                `DELETE FROM charges WHERE loan_id = $1`,
                [loanId]
            );

            // 2. Delete the loan itself
            const res = await client.query(
                `DELETE FROM loans WHERE id = $1 RETURNING id`,
                [loanId]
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

    async getLiquidity(groupId: string) {
        // Must match the same logic as getMonthlyMetrics in charges.service.ts
        // Available = Total collected (via voucher_allocations, excl adminFee) - Total loans ever disbursed
        // Incluye traspasos internos (closeout.service.ts, cierre de cuenta) que crucen
        // la frontera adminFee -- si el ahorro paga una cuota de gestión, esa plata sale
        // de la liquidez, igual que globalCollectedQuery en charges.service.ts.
        const chargesQuery = `
            SELECT
                (SELECT COALESCE(SUM(va.amount), 0)
                 FROM voucher_allocations va
                 JOIN vouchers v ON va.voucher_id = v.id
                 JOIN charges c ON va.charge_id = c.id
                 WHERE c.group_id = $1 AND c.type != 'adminFee')
                +
                (SELECT COALESCE(SUM(
                    CASE WHEN to_type != 'adminFee' THEN amount ELSE 0 END
                    - CASE WHEN from_type != 'adminFee' THEN amount ELSE 0 END
                 ), 0)
                 FROM internal_transfers
                 WHERE group_id = $1)
                as total_collected
        `;

        const loansQuery = `
            SELECT COALESCE(SUM(amount), 0) as total_lent
            FROM loans
            WHERE group_id = $1
        `;

        const [chargesRes, loansRes] = await Promise.all([
            this.db.query(chargesQuery, [groupId]),
            this.db.query(loansQuery, [groupId])
        ]);

        const totalCollected = Number(chargesRes.rows[0].total_collected || 0);
        const totalLent = Number(loansRes.rows[0].total_lent || 0);

        return {
            totalPaid: totalCollected,
            totalApproved: totalLent,
            availableLiquidity: Math.max(0, totalCollected - totalLent)
        };
    }

    async restructureLoan(id: string, newTermMonths: number) {
        // Calculate implementation...
        const client = await this.db.getPool().connect(); // Use pool connection for transaction
        try {
            await client.query('BEGIN');

            const loanRes = await client.query('SELECT * FROM loans WHERE id = $1', [id]);
            if (loanRes.rows.length === 0) throw new Error('Loan not found');
            const loan = loanRes.rows[0];

            // 1. Calculate progress
            // We count fully PAID installments related to this loan. Solo loan_payment
            // (viejo, combinado) o loan_capital (nuevo) -- si contáramos también
            // loan_interest duplicaríamos el conteo de meses pagados en préstamos con
            // capital/interés como cargos separados.
            const paidChargesRes = await client.query(
                `SELECT COUNT(*) as count FROM charges WHERE loan_id = $1 AND status = 'paid' AND type IN ('loan_payment', 'loan_capital')`,
                [id]
            );
            const monthsPaid = parseInt(paidChargesRes.rows[0].count);

            if (newTermMonths <= monthsPaid) {
                throw new Error('New term cannot be less than or equal to already paid months.');
            }

            // 2. Financials
            // Current flat rate logic:
            // Principal/Month = OriginalAmount / OriginalTerm
            // Interest/Month = OriginalAmount * (Rate/100)
            const originalPrincipalPerMonth = parseFloat(loan.original_amount) / parseInt(loan.term_months);
            const principalPaid = originalPrincipalPerMonth * monthsPaid;
            const remainingPrincipal = parseFloat(loan.original_amount) - principalPaid;

            // 3. Update Loan Term
            await client.query('UPDATE loans SET term_months = $1, updated_at = NOW() WHERE id = $2', [newTermMonths, id]);

            // 4. Delete future pending charges
            await client.query(
                `DELETE FROM charges WHERE loan_id = $1 AND status = 'pending'`,
                [id]
            );

            // 5. Generate New Schedule
            // New Principal/Month = RemainingPrincipal / (NewTerm - MonthsPaid)
            // New Interest/Month = RemainingPrincipal * (Rate/100) -> Standard re-amortization typically charges interest on remaining balance

            const remainingMonths = newTermMonths - monthsPaid;
            const newPrincipalPerMonth = remainingPrincipal / remainingMonths;
            // Flat Rate: Interest is always calculated on the ORIGINAL amount, not the remaining balance.
            const newInterestPerMonth = parseFloat(loan.original_amount) * (parseFloat(loan.interest_rate) / 100);
            const newTotalMonthlyPayment = newPrincipalPerMonth + newInterestPerMonth;

            // Start date logic:
            // If loan started at S, and we paid M months. Next payment is M+1 months from S.
            const loanDate = new Date(loan.created_at);

            for (let i = 1; i <= remainingMonths; i++) {
                const instalmentNumber = monthsPaid + i;
                const paymentDate = new Date(loanDate);
                paymentDate.setMonth(paymentDate.getMonth() + instalmentNumber);

                const year = paymentDate.getFullYear();
                const month = String(paymentDate.getMonth() + 1).padStart(2, '0');
                const period = `${year}-${month}`;

                const dueDate = new Date(year, paymentDate.getMonth(), 15);
                dueDate.setHours(23, 59, 59, 999);

                // Capital e interés como cargos independientes -- ver createLoan.
                const chargeQuery = `
                    INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes, loan_id)
                    VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8)
                    ON CONFLICT (group_id, user_id, period, type)
                    DO UPDATE SET amount = charges.amount + EXCLUDED.amount,
                                  notes = charges.notes || ' | ' || EXCLUDED.notes,
                                  loan_id = EXCLUDED.loan_id,
                                  updated_at = NOW()
                `;

                await client.query(chargeQuery, [
                    loan.group_id, loan.user_id, 'loan_capital', newPrincipalPerMonth.toFixed(2), dueDate, period,
                    `Capital ${instalmentNumber}/${newTermMonths} (R) - Préstamo ${id}`, id
                ]);
                await client.query(chargeQuery, [
                    loan.group_id, loan.user_id, 'loan_interest', newInterestPerMonth.toFixed(2), dueDate, period,
                    `Interés ${instalmentNumber}/${newTermMonths} (R) - Préstamo ${id}`, id
                ]);
            }

            await client.query('COMMIT');
            return { success: true, message: 'Loan restructured successfully' };

        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

}
