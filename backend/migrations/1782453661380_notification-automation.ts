import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_category_check;
        ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_category_check
            CHECK (category IN ('payment_reminder', 'fine_notice', 'custom', 'consolidated'));

        CREATE TABLE IF NOT EXISTS notification_automation_config (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID UNIQUE REFERENCES savings_groups(id) ON DELETE CASCADE,
            enabled BOOLEAN NOT NULL DEFAULT false,
            day1_reminder_enabled BOOLEAN NOT NULL DEFAULT true,
            day15_reminder_enabled BOOLEAN NOT NULL DEFAULT true,
            fine_notice_enabled BOOLEAN NOT NULL DEFAULT true,
            fine_notice_interval_days INTEGER NOT NULL DEFAULT 1,
            dry_run BOOLEAN NOT NULL DEFAULT true,
            updated_at TIMESTAMP DEFAULT NOW()
        );
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS notification_automation_config;
        ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_category_check;
        ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_category_check
            CHECK (category IN ('payment_reminder', 'fine_notice', 'custom'));
    `);
}
