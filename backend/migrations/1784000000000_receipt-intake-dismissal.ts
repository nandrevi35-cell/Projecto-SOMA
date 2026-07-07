import { MigrationBuilder } from 'node-pg-migrate';

// Descarte auditable de un comprobante mal recibido (duplicado, ilegible, de otro
// grupo) -- nunca se borra la fila (regla del proyecto: no borrar datos reales), solo
// se marca para que deje de aparecer en las consultas de "pendiente" en cualquier vista.
// `dismissed_by` es TEXT (no FK a users) porque el login de admin es un usuario
// hardcodeado por env vars (JWT `sub` = literal "admin"), no una fila real en `users`.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE whatsapp_receipt_intakes
            ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMP,
            ADD COLUMN IF NOT EXISTS dismissed_by TEXT,
            ADD COLUMN IF NOT EXISTS dismissed_reason TEXT;

        CREATE INDEX IF NOT EXISTS idx_whatsapp_receipt_intakes_dismissed_at
            ON whatsapp_receipt_intakes(dismissed_at)
            WHERE dismissed_at IS NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_whatsapp_receipt_intakes_dismissed_at;
        ALTER TABLE whatsapp_receipt_intakes
            DROP COLUMN IF EXISTS dismissed_at,
            DROP COLUMN IF EXISTS dismissed_by,
            DROP COLUMN IF EXISTS dismissed_reason;
    `);
}
