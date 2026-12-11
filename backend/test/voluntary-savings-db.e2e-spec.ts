import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesReportsService } from '../src/charges/charges-reports.service';
import { AllocationService } from '../src/charges/allocation.service';
import { VoluntarySavingsService } from '../src/charges/voluntary-savings.service';
import { GroupsService } from '../src/groups/groups.service';
import { AutoApplyService } from '../src/receipts/auto-apply.service';
import { rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';

// Ahorro voluntario de diciembre (docs/ahorro-voluntario-diciembre.md) contra Postgres real. Caso
// real: Lorena mandó $20.50 el 9 de diciembre de 2026; el grupo no tiene cuota de diciembre, así
// que la gestión ($0.50) se pagó y los $20 quedaron sin destino.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Ahorro voluntario de diciembre contra PostgreSQL real', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const allocation = new AllocationService(db);
    const voluntary = new VoluntarySavingsService(db, allocation, charges);
    const groups = new GroupsService(db, {} as unknown as TimeService, charges);
    const reports = new ChargesReportsService(db);
    const autoApply = new AutoApplyService(db, allocation, charges, groups, queue, undefined, undefined, voluntary);
    const ACCOUNT = '2200112233';
    const DEC9 = new Date('2026-12-09T17:00:00Z');
    let groupId: string;

    const integrity = async () => rowsOf<{ rule: string }>(await db.query(LEDGER_INTEGRITY_SQL));
    const member = async (name: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ($1, 'Prueba', $2, $3, 'x', true) RETURNING id`,
            [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, id]);
        return id;
    };
    const charge = (userId: string, type: string, amount: number, period: string, due: string, status = 'pending') => db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [groupId, userId, type, amount, due, period, status, status === 'paid' ? amount : null],
    );
    const december = async (userId: string) => rowsOf<{ type: string; amount: number; paid: number; status: string; voluntary: boolean }>(await db.query(
        `SELECT type, amount::float AS amount, paid_amount::float AS paid, status, voluntary
         FROM charges WHERE group_id = $1 AND user_id = $2 AND period = '2026-12' ORDER BY type`,
        [groupId, userId],
    ));
    const intake = async () => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO whatsapp_receipt_intakes (message_id, phone, caption, image_path, received_at)
         VALUES ($1, '593999000111', '', '/tmp/x.jpg', $2) RETURNING id`,
        [randomUUID(), DEC9],
    ))[0].id;

    beforeAll(async () => {
        await db.onModuleInit();
        const suffix = randomUUID().slice(0, 8);
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2026, $2) RETURNING id`,
            [`voluntario-${suffix}`, JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, skipDecember: true, fineType: 'fixed', fineAmount: 2 },
                adminFee: { enabled: true, amount: 0.5 },
                receipts: { destinationAccount: ACCOUNT },
            })],
        ))[0].id;
        await db.query('INSERT INTO auto_payment_config (group_id, enabled, daily_cap) VALUES ($1, true, 30)', [groupId]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('paga la gestión de diciembre y guarda los $20 como ahorro voluntario', async () => {
        const lorena = await member('Lorena');
        await charge(lorena, 'adminFee', 0.5, '2026-12', '2026-12-16T04:59:59Z');
        const result = await voluntary.register(groupId, { userId: lorena, amount: 20.5, paidAt: DEC9, transactionId: `T-${randomUUID()}`, bankName: 'Banco Pichincha' });
        expect(result).toMatchObject({ surplus: 20, settled: 1 });
        expect(await december(lorena)).toEqual([
            { type: 'adminFee', amount: 0.5, paid: 0.5, status: 'paid', voluntary: false },
            { type: 'fee', amount: 20, paid: 20, status: 'paid', voluntary: true },
        ]);
        expect(await integrity()).toEqual([]);
    });

    it('un segundo envío suma al mismo ahorro de diciembre', async () => {
        const mario = await member('Mario');
        await voluntary.register(groupId, { userId: mario, amount: 20, paidAt: DEC9, transactionId: `T-${randomUUID()}`, bankName: 'Banco Pichincha' });
        await voluntary.register(groupId, { userId: mario, amount: 15, paidAt: new Date('2026-12-20T17:00:00Z'), transactionId: `T-${randomUUID()}`, bankName: 'Banco Pichincha' });
        expect(await december(mario)).toEqual([{ type: 'fee', amount: 35, paid: 35, status: 'paid', voluntary: true }]);
        expect(await integrity()).toEqual([]);
    });

    it('primero salda lo atrasado con su multa; solo lo que sobra es ahorro', async () => {
        const nora = await member('Nora');
        // Noviembre vencido: $20 + $2 de multa fija.
        await charge(nora, 'fee', 20, '2026-11', '2026-11-16T04:59:59Z');
        const result = await voluntary.register(groupId, { userId: nora, amount: 42, paidAt: DEC9, transactionId: `T-${randomUUID()}`, bankName: 'Banco Pichincha' });
        expect(result.surplus).toBe(20);
        const [nov] = rowsOf<{ status: string; paid: number; fine: number }>(await db.query(
            `SELECT status, paid_amount::float AS paid, fine_amount::float AS fine FROM charges WHERE group_id = $1 AND user_id = $2 AND period = '2026-11'`,
            [groupId, nora],
        ));
        expect(nov).toEqual({ status: 'paid', paid: 22, fine: 2 });
        expect(await december(nora)).toEqual([{ type: 'fee', amount: 20, paid: 20, status: 'paid', voluntary: true }]);
        expect(await integrity()).toEqual([]);
    });

    it('si no alcanza para lo que debe, no escribe nada', async () => {
        const omar = await member('Omar');
        await charge(omar, 'fee', 20, '2026-11', '2026-11-16T04:59:59Z');
        await expect(voluntary.register(groupId, { userId: omar, amount: 20, paidAt: DEC9 })).rejects.toBeInstanceOf(BadRequestException);
        expect(await december(omar)).toEqual([]);
    });

    it('fuera de diciembre o con una cuota de diciembre normal, no aplica', async () => {
        const paula = await member('Paula');
        await expect(voluntary.register(groupId, { userId: paula, amount: 20, paidAt: new Date('2026-11-20T17:00:00Z') }))
            .rejects.toBeInstanceOf(BadRequestException);
        await charge(paula, 'fee', 20, '2026-12', '2026-12-16T04:59:59Z');
        await expect(voluntary.register(groupId, { userId: paula, amount: 20, paidAt: DEC9 })).rejects.toBeInstanceOf(ConflictException);
    });

    it('suma al ahorro pero no a los aportes del reparto de interés', async () => {
        const rita = await member('Rita');
        await charge(rita, 'fee', 20, '2026-11', '2026-11-16T04:59:59Z');
        await charges.processBatchPayment({ charges: [{ id: rowsOf<{ id: string }>(await db.query(
            `SELECT id FROM charges WHERE group_id = $1 AND user_id = $2 AND period = '2026-11'`, [groupId, rita]))[0].id, amount: 20 }],
        notes: '', paidAt: '2026-11-10T15:00:00Z', groupId });
        await voluntary.register(groupId, { userId: rita, amount: 20, paidAt: DEC9 });
        const distribution = await reports.getInterestDistribution(groupId, 2026) as unknown as {
            current: { distribution: { userId: string; feeContributions: number; ahorro: number }[] };
        };
        const row = distribution.current.distribution.find((m) => m.userId === rita);
        expect(row?.feeContributions).toBe(20);
        expect(row?.ahorro).toBe(40);
    });

    it('por WhatsApp: el comprobante de $20.50 se registra solo', async () => {
        const sara = await member('Sara');
        await charge(sara, 'adminFee', 0.5, '2026-12', '2026-12-16T04:59:59Z');
        const intakeId = await intake();
        const allocationResult = await allocation.buildAllocation(sara, groupId, 20.5, DEC9);
        expect(allocationResult).toMatchObject({ strategy: 'sequential_fill', leftoverAmount: 20 });
        const outcome = await autoApply.tryApply({
            intakeId, userId: sara, groupId, amount: 20.5, transactionId: `WA-${randomUUID()}`, bankName: 'Banco Pichincha',
            destinationAccount: ACCOUNT, receiptDate: '2026-12-09', receivedAt: DEC9, allocationResult,
        });
        expect(outcome).toMatchObject({ applied: true });
        const [resolved] = rowsOf<{ voucher_id: string | null }>(await db.query('SELECT voucher_id FROM whatsapp_receipt_intakes WHERE id = $1', [intakeId]));
        expect(resolved.voucher_id).toBe((outcome as { voucherId: string }).voucherId);
        expect(await december(sara)).toEqual([
            { type: 'adminFee', amount: 0.5, paid: 0.5, status: 'paid', voluntary: false },
            { type: 'fee', amount: 20, paid: 20, status: 'paid', voluntary: true },
        ]);
        expect(await integrity()).toEqual([]);
    });
});
