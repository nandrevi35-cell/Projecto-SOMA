import { MigrationBuilder } from 'node-pg-migrate';

// Aviso por WhatsApp de un pago registrado a mano (panel de pago → "Avisar al socio"): usa
// el mismo outbox que las confirmaciones de comprobantes, pero no tiene comprobante de
// WhatsApp, así que intake_id queda NULL.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('ALTER TABLE receipt_notification_outbox ALTER COLUMN intake_id DROP NOT NULL');
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('DELETE FROM receipt_notification_outbox WHERE intake_id IS NULL');
    pgm.sql('ALTER TABLE receipt_notification_outbox ALTER COLUMN intake_id SET NOT NULL');
}
