import { roundMoney } from '../common/money';
import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database.service';

// Migraciones retroactivas one-shot de datos (no de esquema): consolidar vouchers a
// multi-voucher y dividir cargos loan_payment combinados en loan_capital/loan_interest.
// Utilidades admin de uso puntual (algunas ya no expuestas en la UI). Extraídas de
// ChargesService para adelgazar ese archivo -- lógica idéntica.
const roundCents = roundMoney;

@Injectable()
export class ChargesMigrationsService {
    private readonly logger = new Logger(ChargesMigrationsService.name);

    constructor(private db: DatabaseService) { }

    async migrateToMultiVouchers() {
        console.log('Migrating existing charges to multi-voucher system...');
        const charges = await this.db.query('SELECT id, voucher_url, paid_amount, notes, paid_at FROM charges WHERE voucher_url IS NOT NULL');
        let count = 0;
        for (const row of charges.rows) {
            const exists = await this.db.query('SELECT 1 FROM voucher_allocations WHERE charge_id = $1', [row.id]);
            if (exists.rows.length === 0) {
                const amount = Number(row.paid_amount || 0);
                const vRes = await this.db.query(
                    'INSERT INTO vouchers (url, amount, notes, created_at) VALUES ($1, $2, $3, $4) RETURNING id',
                    [null, amount, row.notes, row.paid_at || new Date()]
                );
                const voucherId = vRes.rows[0].id;
                await this.db.query(
                    'INSERT INTO voucher_allocations (voucher_id, charge_id, amount) VALUES ($1, $2, $3)',
                    [voucherId, row.id, amount]
                );
                count++;
            }
        }
        return { migrated: count };
    }

    // Fase 4 del plan "Valores Independientes": migra retroactivamente las cuotas de
    // préstamo viejas (type='loan_payment', capital+interés combinados) a los dos cargos
    // independientes que el sistema genera desde la Fase 2 (loan_capital/loan_interest).
    // Reutiliza la MISMA fórmula capital_per_month/interest_per_month que ya usan todas
    // las queries de reportes para partir un loan_payment -- el desglose queda 100%
    // consistente con lo que el sistema ya reportaba antes de migrar (aunque el préstamo
    // se haya reestructurado después de generarse esta cuota puntual, ya que los reportes
    // también ignoran eso, ver getGlobalCollections/getMonthlyMetrics). La multa nunca se
    // reparte -- va entera al cargo de interés (mismo criterio: capital no genera multa).
    // Todo o nada por grupo: una sola transacción; dryRun=true reporta sin comprometer
    // nada (ROLLBACK al final).
    async migrateLoanPaymentSplit(groupId: string, dryRun: boolean) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            const chargesRes = await client.query(
                `SELECT c.*, l.amount as loan_amount, l.interest_rate as loan_interest_rate, l.term_months as loan_term_months
                 FROM charges c
                 JOIN loans l ON l.id = c.loan_id
                 WHERE c.group_id = $1 AND c.type = 'loan_payment'
                 FOR UPDATE OF c`,
                [groupId]
            );

            let migrated = 0;
            const report: any[] = [];

            for (const charge of chargesRes.rows) {
                const termMonths = Number(charge.loan_term_months) || 1;
                const capitalPerMonth = Number(charge.loan_amount) / termMonths;
                const interestPerMonth = Number(charge.loan_amount) * (Number(charge.loan_interest_rate) / 100);
                const totalPerMonth = capitalPerMonth + interestPerMonth;
                if (totalPerMonth <= 0) {
                    report.push({ chargeId: charge.id, skipped: true, reason: 'totalPerMonth <= 0' });
                    continue;
                }
                const capitalRatio = capitalPerMonth / totalPerMonth;

                const chargeAmount = roundCents(parseFloat(charge.amount));
                const chargePaid = roundCents(parseFloat(charge.paid_amount || 0));

                // Una cuota con interest_waived (condonada, ver LoansService.waiveLoanInterest)
                // ya tiene `amount` reescrito a solo-capital -- partirla con el ratio teórico
                // del préstamo la corrompería (generaría un interés fantasma sobre un monto
                // que ya es 100% capital). Todo el monto va a capital, interés queda en $0.
                const capitalAmount = charge.interest_waived ? chargeAmount : roundCents(chargeAmount * capitalRatio);
                const interestAmount = charge.interest_waived ? 0 : roundCents(chargeAmount - capitalAmount);
                const capitalPaid = charge.interest_waived ? chargePaid : roundCents(chargePaid * capitalRatio);
                const interestPaid = charge.interest_waived ? 0 : roundCents(chargePaid - capitalPaid);
                const fineAmount = roundCents(parseFloat(charge.fine_amount || 0));

                const capitalStatus = capitalPaid >= capitalAmount ? 'paid' : (capitalPaid > 0 ? 'partial' : 'pending');
                const interestStatus = interestPaid >= interestAmount ? 'paid' : (interestPaid > 0 ? 'partial' : 'pending');

                const capitalNotes = (charge.notes || '').replace(/^Cuota/, 'Capital');
                const interestNotes = (charge.notes || '').replace(/^Cuota/, 'Interés');

                if (dryRun) {
                    report.push({
                        chargeId: charge.id, period: charge.period, status: charge.status,
                        originalAmount: chargeAmount, capitalAmount, interestAmount,
                        sumMatches: roundCents(capitalAmount + interestAmount) === chargeAmount,
                    });
                    migrated++;
                    continue;
                }

                // ON CONFLICT: caso borde de un socio con OTRO préstamo (ya migrado o ya
                // nuevo, Fase 2) que generó loan_capital/loan_interest en el MISMO período
                // -- se suma, igual que createLoan hace con dos loan_payment del mismo mes.
                const capRes = await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, paid_amount, fine_amount, due_date, period, status, notes, loan_id, paid_at, created_at, updated_at, interest_waived)
                     VALUES ($1,$2,'loan_capital',$3,$4,0,$5,$6,$7,$8,$9,$10,$11,NOW(),$12)
                     ON CONFLICT (group_id, user_id, period, type) DO UPDATE SET
                        amount = charges.amount + EXCLUDED.amount,
                        paid_amount = charges.paid_amount + EXCLUDED.paid_amount,
                        notes = charges.notes || ' | ' || EXCLUDED.notes,
                        updated_at = NOW()
                     RETURNING id`,
                    [charge.group_id, charge.user_id, capitalAmount.toFixed(2), capitalPaid.toFixed(2), charge.due_date, charge.period, capitalStatus, capitalNotes, charge.loan_id, charge.paid_at, charge.created_at, !!charge.interest_waived]
                );
                const capitalChargeId = capRes.rows[0].id;

                const intRes = await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, paid_amount, fine_amount, due_date, period, status, notes, loan_id, paid_at, created_at, updated_at, interest_waived)
                     VALUES ($1,$2,'loan_interest',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW(),$13)
                     ON CONFLICT (group_id, user_id, period, type) DO UPDATE SET
                        amount = charges.amount + EXCLUDED.amount,
                        paid_amount = charges.paid_amount + EXCLUDED.paid_amount,
                        fine_amount = charges.fine_amount + EXCLUDED.fine_amount,
                        notes = charges.notes || ' | ' || EXCLUDED.notes,
                        updated_at = NOW()
                     RETURNING id`,
                    [charge.group_id, charge.user_id, interestAmount.toFixed(2), interestPaid.toFixed(2), fineAmount.toFixed(2), charge.due_date, charge.period, interestStatus, interestNotes, charge.loan_id, charge.paid_at, charge.created_at, !!charge.interest_waived]
                );
                const interestChargeId = intRes.rows[0].id;

                // Partir cada voucher_allocation existente en dos, mismo voucher_id, sin
                // crear dinero nuevo -- mismo patrón que settleMemberSavings.
                const allocsRes = await client.query(
                    `SELECT id, voucher_id, amount, fine_amount FROM voucher_allocations WHERE charge_id = $1 FOR UPDATE`,
                    [charge.id]
                );
                for (const alloc of allocsRes.rows) {
                    const allocAmount = roundCents(parseFloat(alloc.amount));
                    const allocCapital = roundCents(allocAmount * capitalRatio);
                    const allocInterest = roundCents(allocAmount - allocCapital);
                    const allocFine = roundCents(parseFloat(alloc.fine_amount || 0));

                    await client.query(
                        `UPDATE voucher_allocations SET charge_id = $1, amount = $2, fine_amount = 0 WHERE id = $3`,
                        [capitalChargeId, allocCapital.toFixed(2), alloc.id]
                    );
                    await client.query(
                        `INSERT INTO voucher_allocations (voucher_id, charge_id, amount, fine_amount, created_at) VALUES ($1,$2,$3,$4,NOW())`,
                        [alloc.voucher_id, interestChargeId, allocInterest.toFixed(2), allocFine.toFixed(2)]
                    );
                }

                await client.query('DELETE FROM charges WHERE id = $1', [charge.id]);
                migrated++;
                report.push({ chargeId: charge.id, capitalChargeId, interestChargeId, period: charge.period });
            }

            if (dryRun) {
                await client.query('ROLLBACK');
            } else {
                await client.query('COMMIT');
            }
            return { dryRun, migrated, totalFound: chargesRes.rows.length, report };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }
}
