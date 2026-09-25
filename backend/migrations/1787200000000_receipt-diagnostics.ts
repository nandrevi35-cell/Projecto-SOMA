import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
        ALTER TABLE shadow_voucher_decisions
            ADD COLUMN IF NOT EXISTS diagnosis JSONB,
            ADD COLUMN IF NOT EXISTS auto_apply_reason TEXT,
            ADD COLUMN IF NOT EXISTS reviewed_cause TEXT,
            ADD COLUMN IF NOT EXISTS reviewed_note TEXT,
            ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
            ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP;

        CREATE TABLE IF NOT EXISTS receipt_diagnostic_events (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            intake_id UUID NOT NULL REFERENCES whatsapp_receipt_intakes(id) ON DELETE CASCADE,
            stage TEXT NOT NULL,
            outcome TEXT NOT NULL,
            reason_code TEXT,
            evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_receipt_diagnostic_events_intake_time
            ON receipt_diagnostic_events(intake_id, created_at);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
        DROP TABLE IF EXISTS receipt_diagnostic_events;
        ALTER TABLE shadow_voucher_decisions
            DROP COLUMN IF EXISTS auto_apply_reason,
            DROP COLUMN IF EXISTS reviewed_cause,
            DROP COLUMN IF EXISTS reviewed_note,
            DROP COLUMN IF EXISTS reviewed_by,
            DROP COLUMN IF EXISTS reviewed_at,
            DROP COLUMN IF EXISTS diagnosis;
    `);
}
