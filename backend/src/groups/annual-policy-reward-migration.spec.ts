import { PGlite } from '@electric-sql/pglite';
import type { MigrationBuilder } from 'node-pg-migrate';
import { up as original } from '../../migrations/1787700000000_annual-policy';
import { up as untilCloseout } from '../../migrations/1787800000000_annual-policy-until-closeout';
import { up } from '../../migrations/1788910000000_annual-policy-reward';

const group = '00000000-0000-4000-8000-000000000001';
const closed = '00000000-0000-4000-8000-000000000002';
const base = { thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50 };

// docs/ahorro-extra.md §2.9: rewardPercent es una cuarta norma opcional, editable hasta aprobar el cierre.
describe('Premios por desempeño en las normas anuales (PostgreSQL)', () => {
    let db: PGlite;
    beforeAll(async () => {
        db = new PGlite();
        await db.exec(`
            CREATE TABLE savings_groups(id uuid PRIMARY KEY,cycle_year integer);
            CREATE TABLE charges(id text,group_id uuid,amount numeric,paid_amount numeric);
            CREATE TABLE loans(id text,group_id uuid,amount numeric);
            CREATE TABLE annual_closeouts(group_id uuid,year integer,status text DEFAULT 'draft');
            CREATE TABLE group_configuration_history(group_id uuid,section text,previous_config jsonb,applied_config jsonb,actor_id uuid);
            INSERT INTO savings_groups VALUES ('${group}',2027),('${closed}',2027);
            INSERT INTO annual_closeouts VALUES ('${closed}',2027,'frozen');
        `);
        for (const migration of [original, untilCloseout, up]) {
            let sql = '';
            await migration({ sql: (value: string) => { sql += value; } } as MigrationBuilder);
            await db.exec(sql);
        }
    }, 30000);
    afterAll(async () => { await db?.close(); });
    beforeEach(async () => { await db.exec('BEGIN'); });
    afterEach(async () => { await db.exec('ROLLBACK'); });

    const update = (id: string, rules: object) =>
        db.query('UPDATE savings_groups SET annual_rules=$1 WHERE id=$2', [rules, id]);

    it('acepta el porcentaje de premios y deja el cambio en el historial', async () => {
        await update(group, { ...base, rewardPercent: 10 });
        await update(group, { ...base, rewardPercent: 12.5 });
        const history = (await db.query<{ applied_config: { rewardPercent: number } }>(
            'SELECT applied_config FROM group_configuration_history WHERE group_id=$1', [group],
        )).rows;
        expect(history.map((row) => row.applied_config.rewardPercent)).toEqual([10, 12.5]);
    });

    it('las normas de siempre siguen valiendo sin premios', async () => {
        await expect(update(group, base)).resolves.toBeDefined();
    });

    // Un error aborta la transacción de la prueba: un caso por prueba.
    it.each([
        ['una clave desconocida', { ...base, premio: 5 }, 'inválidas'],
        ['falta una norma de siempre', { thresholdPercent: 65, bonusPercent: 10, rewardPercent: 5 }, 'inválidas'],
        ['un porcentaje fuera de rango', { ...base, rewardPercent: 101 }, 'entre 0 y 100'],
        ['un valor que no es número', { ...base, rewardPercent: '5' }, 'inválidas'],
    ])('rechaza %s', async (_label, rules, message) => {
        await expect(update(group, rules)).rejects.toThrow(message);
    });

    it('con el cierre aprobado ya no se puede cambiar', async () => {
        await expect(update(closed, { ...base, rewardPercent: 10 })).rejects.toThrow('sus reglas se conservan');
    });
});
