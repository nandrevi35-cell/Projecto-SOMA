import { PGlite } from '@electric-sql/pglite';
import type { MigrationBuilder } from 'node-pg-migrate';
import { up as original } from '../../migrations/1787700000000_annual-policy';
import { up } from '../../migrations/1787800000000_annual-policy-until-closeout';

const group = '00000000-0000-4000-8000-000000000001';
const closed = '00000000-0000-4000-8000-000000000002';
const policy = {
  thresholdPercent: 75,
  bonusPercent: 15,
  suspensionRetentionPercent: 30,
};
describe('Annual rules editable until approval (PostgreSQL)', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE savings_groups(id uuid PRIMARY KEY,cycle_year integer);
      CREATE TABLE charges(id text,group_id uuid,amount numeric,paid_amount numeric,fine_amount numeric,rules_config jsonb);
      CREATE TABLE loans(id text,group_id uuid,amount numeric);
      CREATE TABLE annual_closeouts(group_id uuid,year integer,status text DEFAULT 'draft',snapshot jsonb);
      CREATE TABLE group_configuration_history(group_id uuid,section text,previous_config jsonb,applied_config jsonb,actor_id uuid);
      INSERT INTO savings_groups VALUES ('${group}',2026),('${closed}',2026);
      INSERT INTO charges VALUES ('existing','${group}',20,20,6.5,'{"finePercentage":12.5}');
      INSERT INTO annual_closeouts VALUES ('${closed}',2026,'frozen','{"entitlement":200}');
    `);
    for (const migration of [original, up]) {
      let sql = '';
      await migration({
        sql: (value: string) => {
          sql += value;
        },
      } as MigrationBuilder);
      await db.exec(sql);
    }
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
  it('unlocks an active cycle while preserving paid amounts and fine rules', async () => {
    const before = (await db.query('SELECT * FROM charges')).rows;
    expect(
      (
        await db.query(
          'SELECT annual_rules_locked FROM savings_groups WHERE id=$1',
          [group],
        )
      ).rows[0],
    ).toEqual({ annual_rules_locked: false });
    await db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [
      policy,
      group,
    ]);
    expect((await db.query('SELECT * FROM charges')).rows).toEqual(before);
  });
  it('keeps activity and a draft closeout editable', async () => {
    await db.query("INSERT INTO loans VALUES ('new',$1,100)", [group]);
    await db.query(
      "INSERT INTO charges(id,group_id,amount) VALUES ('new',$1,20)",
      [group],
    );
    await db.query(
      'INSERT INTO annual_closeouts(group_id,year) VALUES ($1,2026)',
      [group],
    );
    await db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [
      policy,
      group,
    ]);
    expect(
      (
        await db.query(
          'SELECT annual_rules_locked FROM savings_groups WHERE id=$1',
          [group],
        )
      ).rows[0],
    ).toEqual({ annual_rules_locked: false });
  });
  it.each(['insert', 'update'])(
    'locks only on approval through %s',
    async (mode) => {
      if (mode === 'insert')
        await db.query(
          "INSERT INTO annual_closeouts VALUES ($1,2026,'frozen','{}')",
          [group],
        );
      else {
        await db.query(
          'INSERT INTO annual_closeouts(group_id,year) VALUES ($1,2026)',
          [group],
        );
        await db.query(
          "UPDATE annual_closeouts SET status='frozen' WHERE group_id=$1",
          [group],
        );
      }
      expect(
        (
          await db.query(
            'SELECT annual_rules_locked FROM savings_groups WHERE id=$1',
            [group],
          )
        ).rows[0],
      ).toEqual({ annual_rules_locked: true });
      await expect(
        db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [
          policy,
          group,
        ]),
      ).rejects.toThrow('cierre ya fue aprobado');
    },
  );
  it('preserves a previously approved snapshot and its lock', async () => {
    expect(
      (
        await db.query(
          'SELECT snapshot FROM annual_closeouts WHERE group_id=$1',
          [closed],
        )
      ).rows[0],
    ).toEqual({ snapshot: { entitlement: 200 } });
    await expect(
      db.query(
        'UPDATE savings_groups SET annual_rules_locked=false WHERE id=$1',
        [closed],
      ),
    ).rejects.toThrow('cierre ya fue aprobado');
  });
  it('still audits edits after financial activity', async () => {
    await db.query("SELECT set_config('soma.actor_id',$1,true)", [group]);
    await db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [
      policy,
      group,
    ]);
    expect(
      (
        await db.query(
          'SELECT actor_id,applied_config FROM group_configuration_history',
        )
      ).rows,
    ).toEqual([{ actor_id: group, applied_config: policy }]);
  });
});
