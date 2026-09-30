import { PGlite } from '@electric-sql/pglite';
import type { MigrationBuilder } from 'node-pg-migrate';
import { up } from '../../migrations/1787700000000_annual-policy';

const legacy = '00000000-0000-4000-8000-000000000001';
const fresh = '00000000-0000-4000-8000-000000000002';
const policy = {
  thresholdPercent: 80,
  bonusPercent: 5,
  suspensionRetentionPercent: 25,
};
describe('Annual policy persistence (PostgreSQL)', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE savings_groups(id uuid PRIMARY KEY);
      CREATE TABLE charges(id text PRIMARY KEY,group_id uuid,amount numeric,paid_amount numeric);
      CREATE TABLE loans(id text PRIMARY KEY,group_id uuid,amount numeric);
      CREATE TABLE annual_closeouts(group_id uuid);
      CREATE TABLE group_configuration_history(group_id uuid,section text,previous_config jsonb,applied_config jsonb,actor_id uuid);
      INSERT INTO savings_groups VALUES ('${legacy}'),('${fresh}');
      INSERT INTO charges VALUES ('historical','${legacy}',20,10);
    `);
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
  it('locks legacy cycles without changing charge money', async () => {
    expect(
      (await db.query('SELECT amount::text,paid_amount::text FROM charges'))
        .rows,
    ).toEqual([{ amount: '20', paid_amount: '10' }]);
    await expect(
      db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [
        policy,
        legacy,
      ]),
    ).rejects.toThrow('ya están fijadas');
  });
  it('allows edits before activity and records actor and previous rules', async () => {
    await db.query("SELECT set_config('soma.actor_id',$1,true)", [fresh]);
    await db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [
      policy,
      fresh,
    ]);
    const rows = (await db.query('SELECT * FROM group_configuration_history'))
      .rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      section: 'annual_policy',
      actor_id: fresh,
      applied_config: policy,
      previous_config: {
        thresholdPercent: 65,
        bonusPercent: 10,
        suspensionRetentionPercent: 50,
      },
    });
  });
  it.each(['charges', 'loans', 'annual_closeouts'])(
    'freezes rules on first %s record',
    async (table) => {
      await db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [
        policy,
        fresh,
      ]);
      await db.query(
        table === 'annual_closeouts'
          ? `INSERT INTO ${table}(group_id) VALUES ($1)`
          : `INSERT INTO ${table}(id,group_id) VALUES ('first',$1)`,
        [fresh],
      );
      expect(
        (
          await db.query(
            'SELECT annual_rules_locked FROM savings_groups WHERE id=$1',
            [fresh],
          )
        ).rows[0],
      ).toEqual({ annual_rules_locked: true });
      await expect(
        db.query(
          'UPDATE savings_groups SET annual_rules_locked=false WHERE id=$1',
          [fresh],
        ),
      ).rejects.toThrow('ya están fijadas');
    },
  );
  it('rejects invalid percentages outside the API', async () => {
    await expect(
      db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [
        { ...policy, bonusPercent: 101 },
        fresh,
      ]),
    ).rejects.toThrow('entre 0 y 100');
  });
});
