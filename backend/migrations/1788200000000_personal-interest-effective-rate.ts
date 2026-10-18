import { MigrationBuilder } from 'node-pg-migrate';

/**
 * La tasa nominal derivada de una efectiva publicada necesita 6 decimales: 4,75 % efectiva anual
 * es 4,6496 % nominal (0,046496). `NUMERIC(7,4)` la redondeaba a 4,65 %. Además se guarda la tasa
 * EFECTIVA, que es la que el banco publica en su tarifario y la que el usuario reconoce.
 *
 * Solo ensancha columnas y agrega una nullable: no cambia ningún dato existente.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE personal_interest_settings
            ALTER COLUMN annual_rate TYPE NUMERIC(9,6),
            ALTER COLUMN annual_rate SET DEFAULT 0.046496,
            ADD COLUMN effective_rate NUMERIC(9,6) DEFAULT 0.0475
                CHECK (effective_rate IS NULL OR (effective_rate > 0 AND effective_rate < 1));
        ALTER TABLE personal_interest_accruals
            ALTER COLUMN annual_rate TYPE NUMERIC(9,6);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE personal_interest_settings DROP COLUMN IF EXISTS effective_rate;
        ALTER TABLE personal_interest_settings ALTER COLUMN annual_rate TYPE NUMERIC(7,4), ALTER COLUMN annual_rate SET DEFAULT 0.0466;
        ALTER TABLE personal_interest_accruals ALTER COLUMN annual_rate TYPE NUMERIC(7,4);
    `);
}
