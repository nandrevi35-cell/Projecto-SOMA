import type { MigrationBuilder } from 'node-pg-migrate';
import { DatabaseService } from '../database.service';
import { WhatsAppService } from '../whatsapp.service';
import { PGlite } from '@electric-sql/pglite';
import { up } from '../../migrations/1788000000000_receipt-messaging-reliability';
import { NotificationQueueService } from './notification-queue.service';
import { ShadowModeService } from '../receipts/shadow-mode.service';
import { AllocationService } from '../charges/allocation.service';

const user = '00000000-0000-0000-0000-000000000001';
const dependent = '00000000-0000-0000-0000-000000000002';
const group = '00000000-0000-0000-0000-000000000003';
const charge = '00000000-0000-0000-0000-000000000004';
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE users(id uuid PRIMARY KEY); CREATE TABLE savings_groups(id uuid PRIMARY KEY,modules_config jsonb);
    CREATE TABLE loans(id uuid PRIMARY KEY,user_id uuid,group_id uuid,status text,amount numeric,interest_rate numeric);
    CREATE TABLE charges(id uuid PRIMARY KEY,user_id uuid,group_id uuid,status text,type text,amount numeric,paid_amount numeric,fine_amount numeric,
      due_date timestamp,loan_id uuid,rules_config jsonb,interest_waived boolean);
    CREATE TABLE vouchers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),transaction_id text,bank_name text);
    CREATE TABLE whatsapp_receipt_intakes(id uuid PRIMARY KEY,processed_at timestamp,voucher_id uuid,dismissed_at timestamp,received_at timestamptz,phone text);
    CREATE TABLE shadow_voucher_decisions(intake_id uuid,parsed_transaction_id text,parsed_bank_name text,parsed_amount numeric);
    CREATE TABLE notification_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),phone text,category text,message text,status text,
      error text,sent_at timestamp,created_at timestamp DEFAULT now(),group_id uuid,closeout_payout_id uuid);
    CREATE TABLE personal_reminder_deliveries(notification_log_id uuid,status text,sent_at timestamp);
    CREATE TABLE annual_closeout_payouts(id uuid,reversed_at timestamp);
    CREATE TABLE annual_closeout_delivery_attempts(id uuid,payout_id uuid,status text,error text,created_at timestamp,completed_at timestamp);
    CREATE TABLE annual_closeout_payout_proofs(payout_id uuid,content bytea,mime_type text,file_name text);
    INSERT INTO users VALUES ('${user}'),('${dependent}'); INSERT INTO savings_groups VALUES ('${group}','{}');
    INSERT INTO vouchers(transaction_id,bank_name) VALUES ('historical','Banco'),('historical','Banco');`);
  let migrationSql = '';
  await up({
    sql: (text: string) => {
      migrationSql = text;
    },
  } as unknown as MigrationBuilder);
  await db.exec(migrationSql);
}, 30000);
afterAll(async () => {
  await db.close();
});
// La cola no envía lo no urgente de noche (nextSendWindow): estas pruebas no dependen de la hora.
beforeEach(() => {
  jest.spyOn(NotificationQueueService.prototype as unknown as { sendWindowFrom: () => Date | null }, 'sendWindowFrom').mockReturnValue(null);
});
afterEach(() => jest.restoreAllMocks());

beforeEach(async () => {
  await db.exec(
    'TRUNCATE notification_logs,notification_deliveries,whatsapp_delivery_events,charges,personal_reminder_deliveries',
  );
});

it('executes both allocation queries against PostgreSQL with conflicting loan/charge columns', async () => {
  await db.query(
    `INSERT INTO charges(id,user_id,group_id,status,type,amount,due_date,interest_waived)
    VALUES ($1,$2,$3,'pending','fee',20.5,'2026-10-15',false)`,
    [charge, user, group],
  );
  const service = new AllocationService(db as unknown as DatabaseService);
  const own = await service.buildAllocation(
    user,
    group,
    20.5,
    new Date('2026-10-06T12:00:00Z'),
  );
  const family = await service.buildAllocationForCandidates(
    [user, dependent],
    group,
    20.5,
    new Date('2026-10-06T12:00:00Z'),
  );
  expect(own.allocations).toEqual([
    { chargeId: charge, amount: 20.5, fine: 0 },
  ]);
  expect(family.allocations[0].chargeId).toBe(charge);
});
it('keeps historical repeated references but rejects a new registration of that reference', async () => {
  const old = await db.query(
    "SELECT count(*)::int n FROM vouchers WHERE transaction_id='historical'",
  );
  expect(old.rows[0]).toEqual({ n: 2 });
  await expect(
    db.exec(
      "INSERT INTO vouchers(transaction_id,bank_name) VALUES ('historical',' banco ')",
    ),
  ).rejects.toThrow('referencia bancaria');
});
it('persists one physical delivery for all family contributors and does not duplicate on enqueue retry', async () => {
  const logs = await db.query<{ id: string }>(
    `INSERT INTO notification_logs(phone,category,message,status) VALUES ('0990000001','consolidated','familia','queued'),('0990000001','consolidated','familia','queued') RETURNING id`,
  );
  const queue = new NotificationQueueService(
    {} as unknown as WhatsAppService,
    db as unknown as DatabaseService,
  );
  await queue.onApplicationShutdown();
  const logIds = logs.rows.map((row) => row.id);
  await queue.enqueue('0990000001', 'familia', () => {}, { logIds });
  await queue.enqueue('0990000001', 'familia', () => {}, { logIds });
  const rows = await db.query(
    'SELECT count(*)::int n FROM notification_deliveries',
  );
  expect(rows.rows[0]).toEqual({ n: 1 });
  expect(
    (
      await db.query(
        'SELECT count(DISTINCT delivery_id)::int n FROM notification_logs',
      )
    ).rows[0],
  ).toEqual({ n: 1 });
});
it('records an early delivery event, correlates it later and never downgrades READ to ERROR', async () => {
  const queue = new NotificationQueueService(
    {} as unknown as WhatsAppService,
    db as unknown as DatabaseService,
  );
  await queue.onApplicationShutdown();
  await queue.recordProviderStatus('provider-1', 'READ');
  await queue.enqueue('0990000001', 'confirmación', () => {});
  await db.exec(
    "UPDATE notification_deliveries SET state='accepted',provider_message_id='provider-1'",
  );
  await queue.recordProviderStatus('provider-1', 'ERROR');
  const result = await db.query(
    'SELECT state,delivered_at IS NOT NULL delivered,read_at IS NOT NULL read FROM notification_deliveries',
  );
  expect(result.rows[0]).toEqual({
    state: 'read',
    delivered: true,
    read: true,
  });
});
it('does not send one delivery twice when two workers try to claim it', async () => {
  const api = {
    numberExists: jest.fn().mockResolvedValue(true),
    sendTextWithResult: jest
      .fn()
      .mockResolvedValue({ success: true, id: 'provider-2' }),
    findRecentAcceptedMessage: jest.fn().mockResolvedValue(null),
  };
  const queue = new NotificationQueueService(
    api as unknown as WhatsAppService,
    db as unknown as DatabaseService,
  );
  await queue.onApplicationShutdown();
  await queue.enqueue('0990000001', 'pago', () => {});
  const row = (
    await db.query<{ id: string }>('SELECT id FROM notification_deliveries')
  ).rows[0];
  const job = {
    id: row.id,
    phone: '0990000001',
    text: 'pago',
    priority: 'high' as const,
    onResult: jest.fn(),
  };
  await Promise.all([
    (
      queue as unknown as { dispatch: (message: typeof job) => Promise<void> }
    ).dispatch(job),
    (
      queue as unknown as { dispatch: (message: typeof job) => Promise<void> }
    ).dispatch(job),
  ]);
  expect(api.sendTextWithResult).toHaveBeenCalledTimes(1);
  expect(
    (await db.query('SELECT state FROM notification_deliveries')).rows[0],
  ).toEqual({ state: 'accepted' });
});

it('keeps the earliest intake eligible when the same receipt arrives concurrently', async () => {
  const earlier = '00000000-0000-0000-0000-000000000005',
    later = '00000000-0000-0000-0000-000000000006';
  const first = new Date('2026-10-06T14:00:00Z'),
    second = new Date('2026-10-06T14:00:01Z');
  await db.query(
    `INSERT INTO whatsapp_receipt_intakes(id,phone,received_at) VALUES ($1,'0990000001',$3),($2,'0990000001',$4)`,
    [earlier, later, first, second],
  );
  await db.query(
    `INSERT INTO shadow_voucher_decisions(intake_id,parsed_transaction_id,parsed_bank_name,parsed_amount) VALUES ($1,'bank-ref','Banco',20.5),($2,'bank-ref','Banco',20.5)`,
    [earlier, later],
  );
  const shadow = Object.create(
    ShadowModeService.prototype,
  ) as ShadowModeService;
  Reflect.set(shadow, 'db', db);
  const service = shadow as unknown as {
    findEquivalentPendingIntake: (
      intake: { id: string; phone: string; received_at: Date },
      parsed: { transactionId: string; bankName: string; amount: number },
    ) => Promise<string | null>;
  };
  const receipt = {
    transactionId: 'bank-ref',
    bankName: 'Banco',
    amount: 20.5,
  };
  expect(
    await service.findEquivalentPendingIntake(
      { id: earlier, phone: '0990000001', received_at: first },
      receipt,
    ),
  ).toBeNull();
  expect(
    await service.findEquivalentPendingIntake(
      { id: later, phone: '0990000001', received_at: second },
      receipt,
    ),
  ).toBe(earlier);
});

it('cancels a queued payment confirmation when its voucher no longer exists', async () => {
  const api = {
    numberExists: jest.fn().mockResolvedValue(true),
    sendTextWithResult: jest.fn(),
    findRecentAcceptedMessage: jest.fn(),
  };
  const queue = new NotificationQueueService(
    api as unknown as WhatsAppService,
    db as unknown as DatabaseService,
  );
  await queue.onApplicationShutdown();
  await queue.enqueue('0990000001', 'pago registrado', () => {});
  await db.exec(
    "UPDATE notification_logs SET receipt_key='voucher:00000000-0000-0000-0000-000000000099:0990000001'",
  );
  const row = (
    await db.query<{ id: string }>('SELECT id FROM notification_deliveries')
  ).rows[0];
  const job = {
    id: row.id,
    phone: '0990000001',
    text: 'pago registrado',
    priority: 'high' as const,
    onResult: jest.fn(),
  };
  await (
    queue as unknown as { dispatch: (message: typeof job) => Promise<void> }
  ).dispatch(job);
  expect(api.sendTextWithResult).not.toHaveBeenCalled();
  expect(
    (await db.query('SELECT state FROM notification_deliveries')).rows[0],
  ).toEqual({ state: 'cancelled' });
});
