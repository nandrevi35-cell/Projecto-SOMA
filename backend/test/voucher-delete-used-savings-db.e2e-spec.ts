import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesSuspensionService } from '../src/charges/charges-suspension.service';
import { GroupsService } from '../src/groups/groups.service';
import { LiquiditySavingsService } from '../src/groups/liquidity-savings.service';
import { AdminFeePayoutService } from '../src/charges/admin-fee-payout.service';
import { AllocationService } from '../src/charges/allocation.service';
import { VoluntarySavingsService } from '../src/charges/voluntary-savings.service';
import { rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';

// Borrar el comprobante de una cuota cuyo ahorro YA se usó (pagar con ahorro, egreso pagado con
// ahorro). Antes se borraba igual: la deuda quedaba pagada con un ahorro que ya no existe
// (traspaso_mayor_que_ahorro) o el egreso quedaba pagado con ahorro que el socio no tiene.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Borrar un comprobante cuyo ahorro ya se usó (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const suspension = new ChargesSuspensionService(db);
    const groups = new GroupsService(db, {} as unknown as TimeService, charges);
    const savings = new LiquiditySavingsService(db);
    const DEC15 = new Date('2026-12-15T15:00:00Z');
    let groupId: string;

    const member = async (name: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ($1, 'Prueba', $2, $3, 'x', true) RETURNING id`,
            [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, id]);
        return id;
    };
    /** Cuota de enero pagada con su propio comprobante; devuelve el comprobante. */
    const paidFee = async (userId: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
             VALUES ($1, $2, 'fee', 20, '2026-01-16T04:59:59Z', '2026-01', 'pending', 0) RETURNING id`,
            [groupId, userId],
        ))[0].id;
        await charges.processBatchPayment({ charges: [{ id, amount: 20 }], notes: '', paidAt: '2026-01-10T15:00:00Z', groupId });
        return rowsOf<{ voucher_id: string }>(await db.query('SELECT voucher_id FROM voucher_allocations WHERE charge_id = $1', [id]))[0].voucher_id;
    };
    const integrity = async () => rowsOf(await db.query(LEDGER_INTEGRITY_SQL));
    const voucherExists = async (id: string) => (await db.query('SELECT 1 FROM vouchers WHERE id = $1', [id])).rows.length === 1;

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`borrar-ahorro-${randomUUID().slice(0, 8)}`, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, skipDecember: true, fineType: 'none' } })],
        ))[0].id;
        suspension.now = () => DEC15;
        savings.now = () => DEC15;
    });
    afterAll(async () => { await db.getPool().end(); });

    it('no borra el comprobante de una cuota cuyo ahorro pagó otra deuda', async () => {
        const ana = await member('Ana');
        const voucher = await paidFee(ana);
        const capital = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
             VALUES ($1, $2, 'loan_capital', 20, '2030-12-16T04:59:59Z', '2026-12', 'pending', 0) RETURNING id`,
            [groupId, ana],
        ))[0].id;
        await suspension.payWithSavings(groupId, ana, { sourceUserId: ana, chargeIds: [capital] });
        expect(await integrity()).toEqual([]);

        await expect(charges.deleteVoucherById(voucher, 'prueba', 'admin')).rejects.toBeInstanceOf(ConflictException);
        expect(await voucherExists(voucher)).toBe(true);
        expect(await integrity()).toEqual([]);
    });

    it('no borra el comprobante de una cuota cuyo ahorro pagó un egreso', async () => {
        const beto = await member('Beto');
        const voucher = await paidFee(beto);
        const movement = await groups.addLiquidityMovement(groupId, { type: 'out', amount: 15, description: 'Beto', period: '2026-09', date: '2026-09-12T15:00:00Z' }) as { id: string };
        await savings.pay(groupId, { movementIds: [movement.id], userId: beto }, 'admin');

        await expect(charges.deleteVoucherById(voucher, 'prueba', 'admin')).rejects.toBeInstanceOf(ConflictException);
        expect(await voucherExists(voucher)).toBe(true);
    });

    it('con el cierre aprobado no borra un comprobante que el cierre ya contó, pero sí uno posterior', async () => {
        const otherGroup = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`cierre-borrar-${randomUUID().slice(0, 8)}`, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'none' } })],
        ))[0].id;
        const mainGroup = groupId;
        groupId = otherGroup;
        try {
            const dani = await member('Dani');
            const counted = await paidFee(dani);
            // El cierre se aprueba con ese pago dentro (las entregas salen de esta foto).
            await db.query(
                `INSERT INTO annual_closeouts (group_id, year, status, snapshot, frozen_at, frozen_by)
                 VALUES ($1, 2026, 'frozen', '{"members": []}'::jsonb, NOW(), 'admin')`,
                [otherGroup],
            );
            await expect(charges.deleteVoucherById(counted, 'prueba', 'admin')).rejects.toBeInstanceOf(ConflictException);
            expect(await voucherExists(counted)).toBe(true);

            // Un pago que llegó después de aprobar no está en la foto: se puede borrar.
            const later = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
                 VALUES ($1, $2, 'loan_capital', 10, '2030-12-16T04:59:59Z', '2026-12', 'pending', 0) RETURNING id`,
                [otherGroup, dani],
            ))[0].id;
            await db.query(`UPDATE annual_closeouts SET frozen_at = NOW() - interval '1 minute' WHERE group_id = $1`, [otherGroup]);
            await charges.processBatchPayment({ charges: [{ id: later, amount: 10 }], notes: '', paidAt: '2026-12-10T15:00:00Z', groupId: otherGroup });
            const laterVoucher = rowsOf<{ voucher_id: string }>(await db.query('SELECT voucher_id FROM voucher_allocations WHERE charge_id = $1', [later]))[0].voucher_id;
            await charges.deleteVoucherById(laterVoucher, 'prueba', 'admin');
            expect(await voucherExists(laterVoucher)).toBe(false);
            expect(await integrity()).toEqual([]);
        } finally {
            groupId = mainGroup;
        }
    });

    it('con el cierre aprobado no se deshace un pago con ahorro que el cierre ya contó', async () => {
        const otherGroup = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`cierre-deshacer-${randomUUID().slice(0, 8)}`, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'none' } })],
        ))[0].id;
        const mainGroup = groupId;
        groupId = otherGroup;
        try {
            const eva = await member('Eva');
            await paidFee(eva);
            const capital = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
                 VALUES ($1, $2, 'loan_capital', 20, '2030-12-16T04:59:59Z', '2026-12', 'pending', 0) RETURNING id`,
                [otherGroup, eva],
            ))[0].id;
            const done = await suspension.payWithSavings(otherGroup, eva, { sourceUserId: eva, chargeIds: [capital] }, 'admin');
            await db.query(
                `INSERT INTO annual_closeouts (group_id, year, status, snapshot, frozen_at, frozen_by)
                 VALUES ($1, 2026, 'frozen', '{"members": []}'::jsonb, NOW(), 'admin')`,
                [otherGroup],
            );
            // El cierre ya le descontó ese ahorro: deshacerlo reabriría la deuda sin devolverle nada.
            await expect(suspension.undoMemberAction(done.actionId!, 'admin')).rejects.toBeInstanceOf(ConflictException);
            const [row] = rowsOf<{ status: string }>(await db.query('SELECT status FROM charges WHERE id = $1', [capital]));
            expect(row.status).toBe('paid');
            // Tampoco se liquida con ahorro (Suspensión, cobro al aval): ese ahorro ya es su entrega.
            const debt = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
                 VALUES ($1, $2, 'loan_interest', 5, '2030-12-16T04:59:59Z', '2026-12', 'pending', 0) RETURNING id`,
                [otherGroup, eva],
            ))[0].id;
            await expect(suspension.settleMemberSavings(otherGroup, eva, DEC15.toISOString(), 'admin', [debt])).rejects.toBeInstanceOf(ConflictException);
            expect((await db.query('SELECT 1 FROM internal_transfers WHERE to_charge_id = $1', [debt])).rows).toHaveLength(0);
            expect(await integrity()).toEqual([]);
        } finally {
            groupId = mainGroup;
        }
    });

    it('con el cierre aprobado, el pago de la gestión no toma el ahorro (ya es la entrega)', async () => {
        const recipient = await member('Admin');
        await db.query('INSERT INTO personal_profiles (user_id) VALUES ($1)', [recipient]);
        const gestionGroup = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`cierre-gestion-${randomUUID().slice(0, 8)}`, JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'none' },
                adminFee: { enabled: true, amount: 0.5, paymentDayOfMonth: 15, frequency: 'monthly' },
                adminFeePayout: { enabled: true, recipientUserId: recipient, since: '2026-12' },
            })],
        ))[0].id;
        const mainGroup = groupId;
        groupId = gestionGroup;
        try {
            const fabi = await member('Fabi');
            await paidFee(fabi);
            const gestion = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
                 VALUES ($1, $2, 'adminFee', 0.5, '2026-12-16T04:59:59.999Z', '2026-12', 'pending', 0) RETURNING id`,
                [gestionGroup, fabi],
            ))[0].id;
            await db.query(
                `INSERT INTO annual_closeouts (group_id, year, status, snapshot, frozen_at, frozen_by)
                 VALUES ($1, 2026, 'frozen', '{"members": []}'::jsonb, NOW(), 'admin')`,
                [gestionGroup],
            );
            const payouts = new AdminFeePayoutService(db, undefined, queue);
            const done = await payouts.runGroup(gestionGroup, new Date('2026-12-16T14:00:00Z'));
            expect(done).toEqual([expect.objectContaining({ period: '2026-12', total: 0.5 })]);
            const [item] = rowsOf<{ charge_id: string; from_fee: string; from_agasajo: string; from_fund: string }>(await db.query(
                'SELECT charge_id, from_fee, from_agasajo, from_fund FROM admin_fee_payout_items WHERE group_id = $1', [gestionGroup]));
            // El grupo la cubre y queda como deuda del socio (se cobra con «Descontar» del fondo).
            expect(item.charge_id).toBe(gestion);
            expect([item.from_fee, item.from_agasajo, item.from_fund].map(Number)).toEqual([0, 0, 0.5]);
            expect(await integrity()).toEqual([]);
        } finally {
            groupId = mainGroup;
        }
    });

    it('con el cierre aprobado no se registra ahorro voluntario de diciembre (no se devolvería)', async () => {
        const voluntary = new VoluntarySavingsService(db, new AllocationService(db), charges);
        const otherGroup = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`cierre-voluntario-${randomUUID().slice(0, 8)}`, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, skipDecember: true, fineType: 'none' } })],
        ))[0].id;
        const mainGroup = groupId;
        groupId = otherGroup;
        try {
            const gabi = await member('Gabi');
            await db.query(
                `INSERT INTO annual_closeouts (group_id, year, status, snapshot, frozen_at, frozen_by)
                 VALUES ($1, 2026, 'frozen', '{"members": []}'::jsonb, NOW(), 'admin')`,
                [otherGroup],
            );
            await expect(voluntary.register(otherGroup, {
                userId: gabi, amount: 20, paidAt: new Date('2026-12-09T17:00:00Z'), transactionId: `T-${randomUUID()}`, bankName: 'Banco Pichincha',
            })).rejects.toBeInstanceOf(BadRequestException);
            expect((await db.query(`SELECT 1 FROM charges WHERE group_id = $1 AND voluntary`, [otherGroup])).rows).toHaveLength(0);
        } finally {
            groupId = mainGroup;
        }
    });

    it('sí borra el comprobante de una cuota cuyo ahorro nadie usó', async () => {
        const caro = await member('Caro');
        const voucher = await paidFee(caro);
        await charges.deleteVoucherById(voucher, 'prueba', 'admin');
        expect(await voucherExists(voucher)).toBe(false);
        expect(await integrity()).toEqual([]);
    });
});
