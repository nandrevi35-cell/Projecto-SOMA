import { ColumnDefinitions, MigrationBuilder } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

// El ciclo económico del grupo es siempre enero–diciembre de un solo año.
// La migración no modifica cargos, préstamos, comprobantes ni pagos existentes.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.addColumn('savings_groups', { cycle_year: { type: 'integer' } });
    pgm.sql(`
        UPDATE savings_groups g
        SET cycle_year = COALESCE(
            (regexp_match(g.name, '(?:19|20)[0-9]{2}'))[1]::integer,
            (SELECT CASE WHEN COUNT(DISTINCT LEFT(c.period, 4)) = 1
                         THEN MIN(LEFT(c.period, 4)::integer) END
             FROM charges c
             WHERE c.group_id = g.id AND c.type IN ('fee', 'Cuota', 'agasajo', 'Agasajo', 'adminFee', 'admin_fee')
               AND c.period ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'),
            CASE WHEN NOT EXISTS (
                SELECT 1 FROM charges c WHERE c.group_id = g.id
                  AND c.type IN ('fee', 'Cuota', 'agasajo', 'Agasajo', 'adminFee', 'admin_fee')
                  AND c.period ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$'
            ) THEN EXTRACT(YEAR FROM g.created_at)::integer END
        )
    `);
    pgm.sql(`
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM savings_groups WHERE cycle_year IS NULL) THEN
                RAISE EXCEPTION 'Hay grupos con cargos en varios años y sin año inequívoco en el nombre. Revise su ciclo antes de migrar.';
            END IF;
        END $$;
    `);
    pgm.alterColumn('savings_groups', 'cycle_year', { notNull: true });
    pgm.addConstraint('savings_groups', 'savings_groups_cycle_year_valid', 'CHECK (cycle_year BETWEEN 2000 AND 2100)');
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.dropConstraint('savings_groups', 'savings_groups_cycle_year_valid');
    pgm.dropColumn('savings_groups', 'cycle_year');
}
