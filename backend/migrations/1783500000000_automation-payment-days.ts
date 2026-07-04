import { MigrationBuilder } from 'node-pg-migrate';

// Flexibiliza los días fijos de recordatorio: en vez de solo día 1 y 15 (dos booleanos),
// se guarda una lista de 1 a 4 días. La grilla de multa re-ancla en cada uno de ellos.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_automation_config
            ADD COLUMN IF NOT EXISTS payment_days INTEGER[] NOT NULL DEFAULT '{1,15}';

        UPDATE notification_automation_config SET payment_days =
            (CASE WHEN day1_reminder_enabled  THEN ARRAY[1]  ELSE ARRAY[]::int[] END) ||
            (CASE WHEN day15_reminder_enabled THEN ARRAY[15] ELSE ARRAY[]::int[] END)
        WHERE payment_days IS NULL OR payment_days = '{1,15}';
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_automation_config DROP COLUMN IF EXISTS payment_days;
    `);
}
