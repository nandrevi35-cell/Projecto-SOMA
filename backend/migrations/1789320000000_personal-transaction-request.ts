import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Movimientos anotados sin internet en la app (docs/app-sin-internet.md): el celular los guarda y
 * los manda al reconectarse con un `request_id` propio. Si el envío se repite (la respuesta no
 * llegó), el mismo `request_id` devuelve el movimiento ya creado en lugar de duplicarlo.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE personal_transactions
            ADD COLUMN IF NOT EXISTS request_id uuid;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_personal_transactions_request
            ON personal_transactions(user_id, request_id)
            WHERE request_id IS NOT NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP INDEX IF EXISTS uq_personal_transactions_request;
        ALTER TABLE personal_transactions DROP COLUMN IF EXISTS request_id;
    `);
}
