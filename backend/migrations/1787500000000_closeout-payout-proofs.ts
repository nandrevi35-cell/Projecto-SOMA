import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    CREATE TABLE annual_closeout_payout_proofs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      group_id UUID NOT NULL,
      year INTEGER NOT NULL,
      user_id UUID NOT NULL REFERENCES users(id),
      payout_id UUID UNIQUE REFERENCES annual_closeout_payouts(id),
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'application/pdf')),
      file_size INTEGER NOT NULL CHECK (file_size > 0 AND file_size <= 5242880),
      sha256 TEXT NOT NULL,
      content BYTEA NOT NULL,
      uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (group_id, year) REFERENCES annual_closeouts(group_id, year)
    );
    CREATE INDEX annual_closeout_payout_proofs_owner
      ON annual_closeout_payout_proofs(group_id, year, user_id);
    ALTER TABLE notification_logs
      ADD COLUMN closeout_payout_id UUID UNIQUE REFERENCES annual_closeout_payouts(id);
    ALTER TABLE notification_logs
      ADD COLUMN closeout_reversal_payout_id UUID UNIQUE REFERENCES annual_closeout_payouts(id);
    CREATE TABLE annual_closeout_delivery_attempts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      payout_id UUID NOT NULL REFERENCES annual_closeout_payouts(id),
      phone TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed')),
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    );
    CREATE INDEX annual_closeout_delivery_attempts_payout
      ON annual_closeout_delivery_attempts(payout_id, created_at DESC);
  `);
}

export async function down(_pgm: MigrationBuilder): Promise<void> {
  throw new Error('Esta migración conserva los comprobantes y no admite borrado automático');
}
