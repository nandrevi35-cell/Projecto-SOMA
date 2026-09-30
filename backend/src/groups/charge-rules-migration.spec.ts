import { PGlite } from '@electric-sql/pglite';
import { up } from '../../migrations/1787600000000_immutable-charge-rules';
import type { MigrationBuilder } from 'node-pg-migrate';

const groupId = '00000000-0000-4000-8000-000000000001';
const loanId = '00000000-0000-4000-8000-000000000002';
const actorId = '00000000-0000-4000-8000-000000000003';
const previous = {
  fees: { enabled: true, fineType: 'fixed', fineAmount: 3 },
  loans: { fineType: 'fixed', fineAmount: 5 },
};
const next = {
  fees: { enabled: false, fineType: 'fixed', fineAmount: 99 },
  loans: { fineType: 'none' },
};

describe('Persisted rules and configuration audit (PostgreSQL)', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE savings_groups (id uuid PRIMARY KEY, modules_config jsonb);
      CREATE TABLE loans (id uuid PRIMARY KEY, group_id uuid, amount numeric, created_at timestamptz DEFAULT now());
      CREATE TABLE charges (id text PRIMARY KEY, group_id uuid, loan_id uuid, amount numeric, paid_amount numeric, fine_amount numeric, created_at timestamptz DEFAULT now());
      CREATE TABLE auto_payment_config (group_id uuid, enabled boolean, daily_cap integer, updated_at timestamptz);
      CREATE TABLE notification_automation_config (group_id uuid, enabled boolean, dry_run boolean, updated_at timestamptz);
    `);
    await db.query('INSERT INTO savings_groups VALUES ($1, $2)', [
      groupId,
      previous,
    ]);
    await db.query(
      'INSERT INTO loans(id, group_id, amount) VALUES ($1, $2, 100)',
      [loanId, groupId],
    );
    await db.query(
      "INSERT INTO charges(id,group_id,loan_id,amount,paid_amount,fine_amount) VALUES ('old',$1,$2,20,10,3)",
      [groupId, loanId],
    );
    let sql = '';
    await up({
      sql: (value: string) => {
        sql += value;
      },
    } as MigrationBuilder);
    await db.exec(sql);
  }, 30000);
  afterAll(async () => {
    await db?.close();
  });
  beforeEach(async () => {
    await db.exec('BEGIN');
  });
  afterEach(async () => {
    await db.exec('ROLLBACK');
  });

  it('preserves every monetary field while freezing the legacy baseline', async () => {
    const result = await db.query(
      'SELECT amount::text, paid_amount::text, fine_amount::text, rules_config FROM charges WHERE id = $1',
      ['old'],
    );
    expect(result.rows[0]).toEqual({
      amount: '20',
      paid_amount: '10',
      fine_amount: '3',
      rules_config: previous,
    });
  });

  it('uses new rules only for new obligations, preserving rules of an existing loan', async () => {
    await db.query(
      'UPDATE savings_groups SET modules_config = $1 WHERE id = $2',
      [next, groupId],
    );
    await db.query(
      "INSERT INTO charges(id,group_id,amount) VALUES ('new-fee',$1,25)",
      [groupId],
    );
    await db.query(
      "INSERT INTO charges(id,group_id,loan_id,amount) VALUES ('new-installment',$1,$2,25)",
      [groupId, loanId],
    );
    const result = await db.query<{ id: string; rules_config: unknown }>(
      'SELECT id, rules_config FROM charges ORDER BY id',
    );
    expect(result.rows.find((row) => row.id === 'old')?.rules_config).toEqual(
      previous,
    );
    expect(
      result.rows.find((row) => row.id === 'new-fee')?.rules_config,
    ).toEqual(next);
    expect(
      result.rows.find((row) => row.id === 'new-installment')?.rules_config,
    ).toEqual(previous);
    await db.query('INSERT INTO loans(id,group_id,amount) VALUES ($1,$2,200)', [
      actorId,
      groupId,
    ]);
    const loan = await db.query(
      'SELECT rules_config FROM loans WHERE id = $1',
      [actorId],
    );
    expect(loan.rows[0]).toEqual({ rules_config: next });
  });

  it('keeps the baseline when restoring a legacy obligation after a configuration change', async () => {
    await db.query(
      'UPDATE savings_groups SET modules_config = $1 WHERE id = $2',
      [next, groupId],
    );
    await db.query(
      "INSERT INTO charges(id,group_id,amount,created_at) VALUES ('restored',$1,20,'2020-01-01')",
      [groupId],
    );
    const result = await db.query(
      "SELECT rules_config FROM charges WHERE id = 'restored'",
    );
    expect(result.rows[0]).toEqual({ rules_config: previous });
  });

  it('rejects replacement of an existing charge rule', async () => {
    await expect(
      db.query('UPDATE charges SET rules_config = $1 WHERE id = $2', [
        next,
        'old',
      ]),
    ).rejects.toThrow('no se pueden modificar');
  });

  it('records the actor and before/after values in the same transaction', async () => {
    await db.query("SELECT set_config('soma.actor_id', $1, true)", [actorId]);
    await db.query(
      'UPDATE savings_groups SET modules_config = $1 WHERE id = $2',
      [next, groupId],
    );
    const history = await db.query(
      `SELECT actor_id, previous_config, applied_config FROM group_configuration_history WHERE group_id = $1 AND section <> 'baseline'`,
      [groupId],
    );
    expect(history.rows).toEqual([
      { actor_id: actorId, previous_config: previous, applied_config: next },
    ]);
  });

  it('does not create history entries when only the timestamp changes', async () => {
    await db.query(
      'INSERT INTO notification_automation_config VALUES ($1, false, true, now())',
      [groupId],
    );
    await db.query(
      'UPDATE notification_automation_config SET updated_at = now() WHERE group_id = $1',
      [groupId],
    );
    const history = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM group_configuration_history WHERE section <> 'baseline'`,
    );
    expect(history.rows[0].count).toBe(1);
  });
});
