import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { roundCents } from './charges.service';

// Cargos que cuentan como "ahorro" del socio -- los únicos que pueden ser origen de un
// traspaso interno.
const SAVINGS_TYPES = ['fee', 'agasajo'];

interface DebtItem {
    chargeId: string;
    userId: string;
    type: string;
    period: string;
    outstanding: number; // amount - (paid_amount - fine_amount), redondeado
    label: string;
}

interface SavingsItem {
    chargeId: string;
    userId: string;
    type: string;
    period: string;
    available: number; // paid neto de multa, menos traspasos previos desde este cargo
}

interface ChargeSnapshotRow {
    chargeId: string;
    before: { status: string; paid_amount: number };
    after: { status: string; paid_amount: number } | null; // null => cargo nuevo, se borra al deshacer
}

interface ConsolidatedCapitalEntry {
    loanId: string;
    period: string;
    totalAmount: number;
    supersededChargeIds: string[];
}

export interface CloseoutStatement {
    groupId: string;
    userId: string;
    closeoutMonth: string;
    linkedUserIds: string[];
    chargeableDebts: DebtItem[];
    omittedChargeIds: string[];
    // Un socio puede tener más de un préstamo activo simultáneo -- cada uno con capital
    // futuro se consolida por separado (nunca solo "el primero", eso dejaba el resto de
    // préstamos con deuda de capital fantasma para siempre).
    consolidatedCapitals: ConsolidatedCapitalEntry[];
    savingsAvailable: SavingsItem[];
    totals: { totalChargeable: number; totalOmitted: number; totalSavingsAvailable: number };
}

@Injectable()
export class CloseoutService {
    private readonly logger = new Logger(CloseoutService.name);

    constructor(private readonly db: DatabaseService) { }

    // Read-only. Reusado tanto por el preview del frontend como por applyCloseout (que
    // vuelve a calcular todo del lado del servidor -- nunca confía en el statement que
    // mandó el cliente, por si los datos cambiaron entre el preview y la confirmación).
    async buildStatement(groupId: string, userId: string, closeoutMonth: string, linkedUserIds: string[] = []): Promise<CloseoutStatement> {
        const runner = this.db;

        // 1. adminFee pendiente/parcial -- se cobra a cabalidad sin importar el período.
        const adminFeeRes = await runner.query(
            `SELECT id, user_id, type, period, amount, paid_amount, fine_amount
             FROM charges WHERE user_id = $1 AND group_id = $2 AND type = 'adminFee' AND status IN ('pending', 'partial')
             ORDER BY period ASC`,
            [userId, groupId],
        );

        // 2. loan_interest: period <= cierre es exigible; period > cierre se omite.
        const loanInterestRes = await runner.query(
            `SELECT id, user_id, type, period, amount, paid_amount, fine_amount
             FROM charges WHERE user_id = $1 AND group_id = $2 AND type = 'loan_interest' AND status IN ('pending', 'partial')
             ORDER BY period ASC`,
            [userId, groupId],
        );

        // 3. fee/agasajo futuros pendientes -- se omiten (ya no tiene sentido seguir
        // pidiendo ahorro a quien se retira). Los de period <= cierre siguen siendo
        // deuda exigible normal (no se perdonan aportes ya vencidos).
        const savingsPendingRes = await runner.query(
            `SELECT id, user_id, type, period, amount, paid_amount, fine_amount
             FROM charges WHERE user_id = $1 AND group_id = $2 AND type IN ('fee', 'agasajo') AND status IN ('pending', 'partial')
             ORDER BY period ASC`,
            [userId, groupId],
        );

        // 4. loan_capital: period <= cierre exigible normal; period > cierre se
        // consolida en UNA sola cuota (comportamiento tipo agasajo: arrastra mes a mes
        // si no se paga, admite abonos parciales, sin multa).
        const loanCapitalRes = await runner.query(
            `SELECT id, user_id, type, period, amount, paid_amount, fine_amount, loan_id
             FROM charges WHERE user_id = $1 AND group_id = $2 AND type = 'loan_capital' AND status IN ('pending', 'partial')
             ORDER BY period ASC`,
            [userId, groupId],
        );

        // 5. loan_payment: formato viejo (capital+interés combinados) de préstamos
        // nunca migrados a capital/interés independientes -- ver "Valores
        // Independientes" en CLAUDE.md. No se intenta partir ni consolidar por
        // separado (eso exigiría la fórmula de loan-math.ts y el préstamo asociado);
        // se trata como una deuda simple: exigible si ya venció, omitida si es futura.
        // Sin esto, un socio con un préstamo nunca migrado quedaría con estas cuotas
        // pendientes para siempre, sin cobrarlas ni omitirlas.
        const loanPaymentRes = await runner.query(
            `SELECT id, user_id, type, period, amount, paid_amount, fine_amount
             FROM charges WHERE user_id = $1 AND group_id = $2 AND type = 'loan_payment' AND status IN ('pending', 'partial')
             ORDER BY period ASC`,
            [userId, groupId],
        );

        const outstandingOf = (c: any) => roundCents(Number(c.amount) - (Number(c.paid_amount || 0) - Number(c.fine_amount || 0)));

        const chargeableDebts: DebtItem[] = [];
        const omittedChargeIds: string[] = [];

        for (const c of adminFeeRes.rows) {
            const outstanding = outstandingOf(c);
            if (outstanding > 0) chargeableDebts.push({ chargeId: c.id, userId: c.user_id, type: c.type, period: c.period, outstanding, label: `Administración ${c.period}` });
        }

        for (const c of loanInterestRes.rows) {
            const outstanding = outstandingOf(c);
            if (c.period <= closeoutMonth) {
                if (outstanding > 0) chargeableDebts.push({ chargeId: c.id, userId: c.user_id, type: c.type, period: c.period, outstanding, label: `Interés ${c.period}` });
            } else {
                omittedChargeIds.push(c.id);
            }
        }

        for (const c of savingsPendingRes.rows) {
            const outstanding = outstandingOf(c);
            if (c.period <= closeoutMonth) {
                if (outstanding > 0) chargeableDebts.push({ chargeId: c.id, userId: c.user_id, type: c.type, period: c.period, outstanding, label: `${c.type === 'agasajo' ? 'Agasajo' : 'Aporte'} ${c.period}` });
            } else {
                omittedChargeIds.push(c.id);
            }
        }

        // Capital: separar los que quedan tal cual (period <= cierre) de los que se
        // consolidan (period > cierre), agrupados por préstamo -- un socio puede tener
        // más de un préstamo activo.
        const futureCapitalByLoan = new Map<string, { chargeIds: string[]; total: number }>();
        for (const c of loanCapitalRes.rows) {
            const outstanding = outstandingOf(c);
            if (c.period <= closeoutMonth) {
                if (outstanding > 0) chargeableDebts.push({ chargeId: c.id, userId: c.user_id, type: c.type, period: c.period, outstanding, label: `Capital ${c.period}` });
                continue;
            }
            if (outstanding <= 0) continue;
            const loanId = c.loan_id;
            if (!loanId) continue; // capital sin préstamo asociado no debería ocurrir, se ignora defensivamente
            const entry = futureCapitalByLoan.get(loanId) || { chargeIds: [], total: 0 };
            entry.chargeIds.push(c.id);
            entry.total = roundCents(entry.total + outstanding);
            futureCapitalByLoan.set(loanId, entry);
        }

        for (const c of loanPaymentRes.rows) {
            const outstanding = outstandingOf(c);
            if (c.period <= closeoutMonth) {
                if (outstanding > 0) chargeableDebts.push({ chargeId: c.id, userId: c.user_id, type: c.type, period: c.period, outstanding, label: `Cuota préstamo (formato antiguo) ${c.period}` });
            } else {
                omittedChargeIds.push(c.id);
            }
        }

        // Un préstamo por entrada -- un socio puede tener más de uno activo a la vez,
        // cada uno se consolida por separado (ver ConsolidatedCapitalEntry).
        const consolidatedCapitals: ConsolidatedCapitalEntry[] = [];
        for (const [loanId, entry] of futureCapitalByLoan) {
            if (entry.total <= 0) continue;
            consolidatedCapitals.push({ loanId, period: closeoutMonth, totalAmount: entry.total, supersededChargeIds: entry.chargeIds });
            chargeableDebts.push({ chargeId: `consolidated-${loanId}`, userId, type: 'loan_capital', period: closeoutMonth, outstanding: entry.total, label: 'Capital consolidado (retiro)' });
        }

        // Ahorro disponible: fee/agasajo pagados (parcial o total) del socio + los
        // vinculados, neto de traspasos previos ya salidos de ese mismo cargo.
        const allSavingsUserIds = [userId, ...linkedUserIds];
        const savingsRes = await runner.query(
            `SELECT c.id, c.user_id, c.type, c.period, c.amount, c.paid_amount, c.fine_amount,
                    COALESCE((SELECT SUM(amount) FROM internal_transfers WHERE from_charge_id = c.id), 0) as already_transferred
             FROM charges c
             WHERE c.user_id = ANY($1::uuid[]) AND c.group_id = $2 AND c.type = ANY($3::text[])
               AND c.status IN ('paid', 'partial') AND c.paid_amount > 0
             ORDER BY c.period ASC`,
            [allSavingsUserIds, groupId, SAVINGS_TYPES],
        );

        const savingsAvailable: SavingsItem[] = [];
        for (const c of savingsRes.rows) {
            const netPaid = roundCents(Number(c.paid_amount || 0) - Number(c.fine_amount || 0));
            const available = roundCents(netPaid - Number(c.already_transferred || 0));
            if (available > 0) {
                savingsAvailable.push({ chargeId: c.id, userId: c.user_id, type: c.type, period: c.period, available });
            }
        }

        const totals = {
            totalChargeable: roundCents(chargeableDebts.reduce((s, d) => s + d.outstanding, 0)),
            totalOmitted: 0, // informativo -- se completa abajo si hace falta valor monetario de lo omitido
            totalSavingsAvailable: roundCents(savingsAvailable.reduce((s, a) => s + a.available, 0)),
        };

        return { groupId, userId, closeoutMonth, linkedUserIds, chargeableDebts, omittedChargeIds, consolidatedCapitals, savingsAvailable, totals };
    }

    // Transacción única: omite, consolida capital y traspasa ahorro elegido. Toda la
    // reversibilidad depende del snapshot que se guarda acá -- cualquier acción nueva
    // que se agregue a este método debe capturar su propio before/after.
    async applyCloseout(groupId: string, userId: string, closeoutMonth: string, linkedUserIds: string[], settleChargeIds: string[], performedBy?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            const activeRes = await client.query(`SELECT id FROM member_closures WHERE group_id = $1 AND user_id = $2 AND status = 'active'`, [groupId, userId]);
            if (activeRes.rows.length > 0) {
                throw new ConflictException('Este socio ya tiene un cierre activo. Deshazlo antes de aplicar uno nuevo.');
            }

            const statement = await this.buildStatement(groupId, userId, closeoutMonth, linkedUserIds);
            const snapshot: ChargeSnapshotRow[] = [];

            // 1. Omitir cargos futuros (fee/agasajo/loan_interest).
            for (const chargeId of statement.omittedChargeIds) {
                const before = await this.lockChargeState(client, chargeId);
                await client.query(`UPDATE charges SET status = 'omitted', updated_at = NOW() WHERE id = $1`, [chargeId]);
                snapshot.push({ chargeId, before, after: { status: 'omitted', paid_amount: before.paid_amount } });
            }

            // 2. Consolidar capital futuro en una sola cuota tipo agasajo -- una por
            // cada préstamo activo del socio, nunca solo "el primero" (un socio puede
            // tener más de un préstamo simultáneo).
            const consolidatedChargeIdByLoan = new Map<string, string>();
            for (const cc of statement.consolidatedCapitals) {
                if (cc.totalAmount <= 0) continue;
                for (const chargeId of cc.supersededChargeIds) {
                    const before = await this.lockChargeState(client, chargeId);
                    await client.query(`UPDATE charges SET status = 'omitted', updated_at = NOW() WHERE id = $1`, [chargeId]);
                    snapshot.push({ chargeId, before, after: { status: 'omitted', paid_amount: before.paid_amount } });
                }
                const dueDate = this.endOfMonth(cc.period);
                const insertRes = await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes, loan_id)
                     VALUES ($1, $2, 'loan_capital', $3, $4, $5, 'pending', $6, $7)
                     RETURNING id`,
                    [groupId, userId, cc.totalAmount.toFixed(2), dueDate, cc.period, `Capital consolidado por cierre de cuenta (retiro) - Préstamo ${cc.loanId}`, cc.loanId],
                );
                const consolidatedChargeId = insertRes.rows[0].id;
                consolidatedChargeIdByLoan.set(cc.loanId, consolidatedChargeId);
                snapshot.push({ chargeId: consolidatedChargeId, before: { status: 'pending', paid_amount: 0 }, after: null });
            }

            // 3. Traspasos internos: recorrer settleChargeIds en el orden elegido por el
            // admin, cubriendo cada uno con el ahorro disponible (más antiguo primero).
            const transfers: { fromChargeId: string; fromUserId: string; fromType: string; toChargeId: string; toUserId: string; toType: string; amount: number }[] = [];
            const remainingSavings = statement.savingsAvailable.map(s => ({ ...s }));
            const closeoutDebtById = new Map(statement.chargeableDebts.map(d => [d.chargeId, d]));

            for (const rawChargeId of settleChargeIds || []) {
                const debt = closeoutDebtById.get(rawChargeId);
                if (!debt) continue; // id no reconocido (ya saldado, no pertenece a este socio, etc.) -- se ignora, no revienta el cierre completo

                const isConsolidated = rawChargeId.startsWith('consolidated-');
                // "consolidated-" solo se recorta una vez (String.replace con string, no
                // regex, no afecta los guiones internos del UUID del préstamo).
                const targetChargeId = isConsolidated
                    ? consolidatedChargeIdByLoan.get(rawChargeId.replace('consolidated-', '')) ?? null
                    : rawChargeId;
                if (!targetChargeId) continue;

                let need = debt.outstanding;
                for (const s of remainingSavings) {
                    if (need <= 0) break;
                    if (s.available <= 0) continue;
                    const applied = roundCents(Math.min(need, s.available));
                    if (applied <= 0) continue;

                    transfers.push({ fromChargeId: s.chargeId, fromUserId: s.userId, fromType: s.type, toChargeId: targetChargeId, toUserId: userId, toType: debt.type, amount: applied });
                    s.available = roundCents(s.available - applied);
                    need = roundCents(need - applied);
                }
            }

            for (const t of transfers) {
                const before = await this.lockChargeState(client, t.toChargeId);
                const newPaid = roundCents(before.paid_amount + t.amount);
                const totalRes = await client.query('SELECT amount FROM charges WHERE id = $1', [t.toChargeId]);
                const totalAmount = Number(totalRes.rows[0].amount);
                const newStatus = newPaid >= totalAmount ? 'paid' : 'partial';
                await client.query(`UPDATE charges SET paid_amount = $1, status = $2, updated_at = NOW() WHERE id = $3`, [newPaid.toFixed(2), newStatus, t.toChargeId]);

                const existing = snapshot.find(s => s.chargeId === t.toChargeId);
                if (existing) {
                    // Si `after` ya era null (cargo recién creado por este mismo cierre,
                    // ej. el capital consolidado), se deja tal cual -- el undo lo borra
                    // igual sin importar cuánto se le haya transferido después. Sobreescribir
                    // este marcador con un after real dejaba, tras un undo, el cargo
                    // consolidado vivo Y los cargos originales restaurados: deuda duplicada.
                    if (existing.after !== null) {
                        existing.after = { status: newStatus, paid_amount: newPaid };
                    }
                } else {
                    snapshot.push({ chargeId: t.toChargeId, before, after: { status: newStatus, paid_amount: newPaid } });
                }
            }

            const totalSettled = roundCents(transfers.reduce((s, t) => s + t.amount, 0));
            const totalOmittedAmount = 0; // los cargos omitidos no representan un monto "perdido" contable, solo se dejan de exigir

            // net_balance = lo exigible que quedó SIN saldar (positivo = el socio aún
            // debe esa diferencia). Restar además totalSavingsAvailable duplicaría el
            // ahorro no usado como si también fuera deuda o devolución -- ese ahorro
            // sobrante se reporta aparte (statement.totals.totalSavingsAvailable -
            // totalSettled), nunca se resta dos veces del mismo balance.
            const netBalance = roundCents(statement.totals.totalChargeable - totalSettled);

            const closureRes = await client.query(
                `INSERT INTO member_closures (group_id, user_id, closeout_month, statement, snapshot, total_charged, total_omitted, total_settled, net_balance, status, performed_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', $10)
                 RETURNING id`,
                [
                    groupId, userId, closeoutMonth,
                    JSON.stringify(statement), JSON.stringify(snapshot),
                    statement.totals.totalChargeable, totalOmittedAmount, totalSettled,
                    netBalance,
                    performedBy || null,
                ],
            );
            const closureId = closureRes.rows[0].id;

            // Se ancla `date` al mes de cierre (fin de mes) en vez de dejar el DEFAULT
            // NOW() de la tabla -- las consultas de recaudación mensual (getMonthlyCollections/
            // getMonthlyMetrics, vía transferTypeDeltaCTE) bucketan por esta fecha, y si el
            // admin aplica el cierre en una fecha real distinta al mes que está cerrando
            // (ej. cierra julio pero confirma en agosto), la plata se atribuiría al mes
            // equivocado si se usara la fecha real de ejecución.
            const transferDate = this.endOfMonth(closeoutMonth);
            for (const t of transfers) {
                await client.query(
                    `INSERT INTO internal_transfers (group_id, closure_id, from_charge_id, to_charge_id, from_user_id, to_user_id, from_type, to_type, amount, date)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                    [groupId, closureId, t.fromChargeId, t.toChargeId, t.fromUserId, t.toUserId, t.fromType, t.toType, t.amount.toFixed(2), transferDate],
                );
            }

            await client.query('COMMIT');
            return { success: true, closureId, statement, totalSettled };
        } catch (error) {
            await client.query('ROLLBACK');
            this.logger.error(`applyCloseout falló para usuario ${userId} en grupo ${groupId}`, error as Error);
            throw error;
        } finally {
            client.release();
        }
    }

    // Deshacer todo-o-nada: si CUALQUIER fila tocada por el cierre cambió desde
    // entonces (ej. llegó un pago nuevo sobre un cargo que el cierre había saldado),
    // se rechaza el undo completo -- nunca una reversión parcial.
    async reverseCloseout(closureId: string, reversedBy?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            const closureRes = await client.query(`SELECT * FROM member_closures WHERE id = $1 FOR UPDATE`, [closureId]);
            if (closureRes.rows.length === 0) {
                await client.query('ROLLBACK');
                throw new NotFoundException('Cierre no encontrado');
            }
            const closure = closureRes.rows[0];
            if (closure.status !== 'active') {
                await client.query('ROLLBACK');
                throw new ConflictException('Este cierre ya fue deshecho');
            }

            const snapshot: ChargeSnapshotRow[] = closure.snapshot;

            for (const row of snapshot) {
                const current = await client.query('SELECT status, paid_amount FROM charges WHERE id = $1', [row.chargeId]);
                if (row.after === null) {
                    // Cargo creado por el cierre (capital consolidado) -- debe seguir existiendo tal cual se dejó.
                    if (current.rows.length === 0) {
                        await client.query('ROLLBACK');
                        throw new ConflictException(`El cargo consolidado ${row.chargeId} ya no existe -- no se puede deshacer el cierre de forma segura.`);
                    }
                    continue;
                }
                if (current.rows.length === 0) {
                    await client.query('ROLLBACK');
                    throw new ConflictException(`El cargo ${row.chargeId} ya no existe -- no se puede deshacer el cierre de forma segura.`);
                }
                const actualPaid = roundCents(Number(current.rows[0].paid_amount || 0));
                const actualStatus = current.rows[0].status;
                if (actualStatus !== row.after.status || actualPaid !== roundCents(row.after.paid_amount)) {
                    await client.query('ROLLBACK');
                    throw new ConflictException(`El cargo ${row.chargeId} cambió desde el cierre (ej. un pago nuevo) -- se rechaza el deshacer completo, sin reversión parcial.`);
                }
            }

            // Todo calza: revertir en orden inverso.
            for (const row of snapshot) {
                if (row.after === null) {
                    await client.query('DELETE FROM charges WHERE id = $1', [row.chargeId]);
                    continue;
                }
                await client.query(
                    `UPDATE charges SET status = $1, paid_amount = $2, updated_at = NOW() WHERE id = $3`,
                    [row.before.status, row.before.paid_amount.toFixed(2), row.chargeId],
                );
            }

            await client.query('DELETE FROM internal_transfers WHERE closure_id = $1', [closureId]);
            await client.query(
                `UPDATE member_closures SET status = 'reversed', reversed_at = NOW(), reversed_by = $1 WHERE id = $2`,
                [reversedBy || null, closureId],
            );

            await client.query('COMMIT');
            return { success: true };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async listClosures(groupId: string) {
        const res = await this.db.query(
            `SELECT mc.*, TRIM(CONCAT(u.first_name, ' ', u.middle_name, ' ', u.second_name, ' ', u.second_last_name)) as member_name
             FROM member_closures mc
             JOIN users u ON u.id = mc.user_id
             WHERE mc.group_id = $1
             ORDER BY mc.performed_at DESC`,
            [groupId],
        );
        return res.rows;
    }

    async isMemberClosed(groupId: string, userId: string): Promise<boolean> {
        const res = await this.db.query(`SELECT 1 FROM member_closures WHERE group_id = $1 AND user_id = $2 AND status = 'active'`, [groupId, userId]);
        return res.rows.length > 0;
    }

    // Devuelve el set de userIds cerrados de un grupo -- para que los llamadores que
    // filtran muchos socios a la vez (generación de cuotas, notificaciones) no hagan
    // una query por socio.
    async getClosedUserIds(groupId: string): Promise<Set<string>> {
        const res = await this.db.query(`SELECT user_id FROM member_closures WHERE group_id = $1 AND status = 'active'`, [groupId]);
        return new Set(res.rows.map(r => r.user_id));
    }

    private async lockChargeState(client: PoolClient, chargeId: string): Promise<{ status: string; paid_amount: number }> {
        const res = await client.query('SELECT status, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [chargeId]);
        if (res.rows.length === 0) throw new NotFoundException(`Cargo ${chargeId} no encontrado`);
        return { status: res.rows[0].status, paid_amount: roundCents(Number(res.rows[0].paid_amount || 0)) };
    }

    private endOfMonth(period: string): Date {
        const [year, month] = period.split('-').map(Number);
        return new Date(year, month, 0, 23, 59, 59, 999);
    }
}
