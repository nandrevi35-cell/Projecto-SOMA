import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS notification_logs (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            member_name VARCHAR(255),
            phone VARCHAR(50),
            category VARCHAR(20) NOT NULL CHECK (category IN ('payment_reminder', 'fine_notice', 'custom')),
            period VARCHAR(7),
            message TEXT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'simulated')),
            error TEXT,
            created_at TIMESTAMP DEFAULT NOW(),
            sent_at TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_notification_logs_group ON notification_logs(group_id, created_at DESC);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS notification_logs;
    `);
}
