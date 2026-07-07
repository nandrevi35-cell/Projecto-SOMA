import { MigrationBuilder } from 'node-pg-migrate';

// Para el panel de Eventos (Fase 8G): distinguir el tipo exacto de cada notificación
// de receipt_status ya guardada (registrado completo/parcial, comprobante no
// procesado, escalado a miembro/admin, voucher borrado) sin tener que parsear el
// texto del mensaje -- frágil y evitable con una columna.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_logs ADD COLUMN IF NOT EXISTS subtype TEXT;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_logs DROP COLUMN IF EXISTS subtype;
    `);
}
