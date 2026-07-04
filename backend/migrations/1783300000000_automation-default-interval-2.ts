import { MigrationBuilder } from 'node-pg-migrate';

// El modelo de agenda (dos quincenas ancladas al 1 y 15) ofrece intervalos de multa
// de 2/3/4 días. El default original (1 = todos los días) ya no aplica: lo subimos a 2
// y normalizamos las filas existentes que quedaron en 1.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_automation_config
            ALTER COLUMN fine_notice_interval_days SET DEFAULT 2;
        UPDATE notification_automation_config
            SET fine_notice_interval_days = 2
            WHERE fine_notice_interval_days < 2;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_automation_config
            ALTER COLUMN fine_notice_interval_days SET DEFAULT 1;
    `);
}
