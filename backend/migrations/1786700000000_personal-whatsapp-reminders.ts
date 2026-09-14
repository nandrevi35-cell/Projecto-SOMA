import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_category_check;
    ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_category_check
      CHECK (category IN ('payment_reminder', 'fine_notice', 'custom', 'personal_reminder', 'consolidated', 'loan_disbursed', 'receipt_status'));

    CREATE TABLE IF NOT EXISTS personal_reminder_deliveries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES personal_profiles(user_id) ON DELETE CASCADE,
      source_type varchar(32) NOT NULL CHECK (source_type IN ('obligation', 'loan')),
      source_id uuid NOT NULL,
      reminder_date date NOT NULL,
      channel varchar(20) NOT NULL DEFAULT 'whatsapp' CHECK (channel = 'whatsapp'),
      notification_log_id uuid REFERENCES notification_logs(id) ON DELETE SET NULL,
      status varchar(20) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
      created_at timestamptz NOT NULL DEFAULT now(),
      sent_at timestamptz,
      UNIQUE (user_id, source_type, source_id, reminder_date, channel)
    );
    CREATE INDEX IF NOT EXISTS idx_personal_reminder_deliveries_user
      ON personal_reminder_deliveries(user_id, reminder_date DESC);
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    DROP TABLE IF EXISTS personal_reminder_deliveries;
    ALTER TABLE notification_logs DROP CONSTRAINT IF EXISTS notification_logs_category_check;
    ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_category_check
      CHECK (category IN ('payment_reminder', 'fine_notice', 'custom', 'consolidated', 'loan_disbursed', 'receipt_status'));
  `);
}
