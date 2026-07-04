import { MigrationBuilder } from 'node-pg-migrate';

// Guarda qué variante se envió en cada notificación consolidada (recordatorio día 1,
// último aviso día 15, multa fresca/arrastrada), para el registro por persona en la tarjeta.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_logs
            ADD COLUMN IF NOT EXISTS notice_kind VARCHAR(24);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_logs DROP COLUMN IF EXISTS notice_kind;
    `);
}
