import { MigrationBuilder } from 'node-pg-migrate';

// Notificación automática del "plan de pago" cuando se genera un préstamo a nombre de
// un miembro (monto, interés, cuota mensual, total, calendario de cuotas). Reusa
// notification_logs igual que las demás categorías (mora/multas/receipt_status) para
// que también aparezca en el NotificationsPanel, sin una tabla de auditoría paralela.
// `loans.notified_at` evita mandar el plan dos veces por el mismo préstamo si el flujo
// de creación se reintenta.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE loans ADD COLUMN IF NOT EXISTS notified_at TIMESTAMP;

        ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_category_check;
        ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_category_check
            CHECK (category IN ('payment_reminder', 'fine_notice', 'custom', 'consolidated', 'receipt_status', 'loan_disbursed'));
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_category_check;
        ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_category_check
            CHECK (category IN ('payment_reminder', 'fine_notice', 'custom', 'consolidated', 'receipt_status'));

        ALTER TABLE loans DROP COLUMN IF EXISTS notified_at;
    `);
}
