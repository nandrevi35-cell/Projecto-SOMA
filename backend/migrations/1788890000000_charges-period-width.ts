import { MigrationBuilder } from 'node-pg-migrate';

/**
 * charges.period nació como VARCHAR(7) ('YYYY-MM'), pero los cargos de actividades extra
 * usan 'YYYY-MM:ea_<8 hex>' (19 caracteres, ExtraActivitiesService.createActivity). En una base
 * creada desde cero con las migraciones, crear una actividad fallaba con "value too long for
 * type character varying(7)"; producción debe tener la columna ensanchada a mano (deriva de
 * esquema, ver 1788300000000_reconcile-schema-drift), por eso nadie lo notó. Lo destapó el
 * primer e2e que crea una actividad (test/capital-books-db.e2e-spec.ts).
 *
 * Solo ENSANCHA: si la columna ya es más larga (o texto sin límite), no la toca, para no
 * achicar la de producción.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DO $$
        DECLARE len integer;
        BEGIN
            SELECT character_maximum_length INTO len
              FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'charges' AND column_name = 'period';
            IF len IS NOT NULL AND len < 30 THEN
                ALTER TABLE charges ALTER COLUMN period TYPE varchar(30);
            END IF;
        END $$;
    `);
}

export async function down(): Promise<void> {
    // No se vuelve a achicar: ya podría haber cargos de actividad con períodos largos.
}
