import { MigrationBuilder } from 'node-pg-migrate';

// Soporte para notificar al miembro por WhatsApp el estado de su comprobante (pago
// registrado completo/parcial, no se pudo procesar, o escalado a un administrador tras
// una 2da falla consecutiva). `notified_at` evita mandar más de un aviso por el mismo
// intake si el pipeline se reintenta; la categoría nueva reusa `notification_logs`
// (mismo patrón que la automatización de mora/multas) para que también aparezca en el
// NotificationsPanel existente, sin duplicar una tabla de auditoría paralela.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE whatsapp_receipt_intakes
            ADD COLUMN IF NOT EXISTS notified_at TIMESTAMP;

        ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_category_check;
        ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_category_check
            CHECK (category IN ('payment_reminder', 'fine_notice', 'custom', 'consolidated', 'receipt_status'));
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_category_check;
        ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_category_check
            CHECK (category IN ('payment_reminder', 'fine_notice', 'custom', 'consolidated'));

        ALTER TABLE whatsapp_receipt_intakes
            DROP COLUMN IF EXISTS notified_at;
    `);
}
