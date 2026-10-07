import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    ALTER TABLE whatsapp_receipt_intakes
      ADD COLUMN processing_attempts integer NOT NULL DEFAULT 0,
      ADD COLUMN processing_lease_until timestamptz,
      ADD COLUMN next_processing_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN processing_error text,
      ADD COLUMN processing_alerted_at timestamptz;

    CREATE TABLE notification_deliveries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      source_key text UNIQUE NOT NULL,
      phone text NOT NULL,
      message text NOT NULL,
      media jsonb,
      priority text NOT NULL DEFAULT 'normal',
      state text NOT NULL DEFAULT 'queued'
        CHECK (state IN ('queued','processing','retry','accepted','delivered','read','review','cancelled')),
      attempts integer NOT NULL DEFAULT 0,
      next_attempt_at timestamptz NOT NULL DEFAULT now(),
      lease_until timestamptz,
      provider_message_id text,
      error text,
      created_at timestamptz NOT NULL DEFAULT now(),
      accepted_at timestamptz,
      delivered_at timestamptz,
      read_at timestamptz
    );
    CREATE INDEX notification_deliveries_due ON notification_deliveries(next_attempt_at)
      WHERE state IN ('queued','retry','processing');
    CREATE UNIQUE INDEX notification_deliveries_provider ON notification_deliveries(provider_message_id)
      WHERE provider_message_id IS NOT NULL;
    CREATE TABLE whatsapp_delivery_events (message_id text PRIMARY KEY,status text NOT NULL,level integer NOT NULL,event_at timestamptz NOT NULL DEFAULT now());
    ALTER TABLE notification_logs ADD COLUMN delivery_id uuid REFERENCES notification_deliveries(id),
      ADD COLUMN receipt_key text;
    CREATE UNIQUE INDEX notification_logs_receipt_key ON notification_logs(receipt_key) WHERE receipt_key IS NOT NULL;
    CREATE INDEX notification_logs_delivery ON notification_logs(delivery_id);

    CREATE TABLE receipt_notification_outbox (
      voucher_id uuid PRIMARY KEY REFERENCES vouchers(id) ON DELETE CASCADE,
      intake_id uuid NOT NULL REFERENCES whatsapp_receipt_intakes(id),
      group_id uuid NOT NULL REFERENCES savings_groups(id),
      attempts integer NOT NULL DEFAULT 0,
      lease_until timestamptz,
      next_attempt_at timestamptz NOT NULL DEFAULT now(),
      error text,
      completed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE notification_automation_runs (
      group_id uuid NOT NULL REFERENCES savings_groups(id),
      run_day date NOT NULL,
      kind text NOT NULL DEFAULT 'daily',
      origin text NOT NULL,
      state text NOT NULL,
      lease_until timestamptz,
      error text,
      evaluated integer NOT NULL DEFAULT 0,
      queued integer NOT NULL DEFAULT 0,
      started_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz,
      PRIMARY KEY (group_id,run_day,kind)
    );

    -- Historical vouchers stay untouched. Guard only new registrations, across
    -- manual/automatic paths and different users/groups, under one bank-reference lock.
    CREATE FUNCTION guard_new_voucher_reference() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF nullif(btrim(NEW.transaction_id), '') IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('bank-reference:' || lower(btrim(coalesce(NEW.bank_name,''))) || ':' || btrim(NEW.transaction_id), 0));
        IF EXISTS (SELECT 1 FROM vouchers v WHERE btrim(v.transaction_id)=btrim(NEW.transaction_id)
          AND lower(btrim(coalesce(v.bank_name,'')))=lower(btrim(coalesce(NEW.bank_name,'')))) THEN
          RAISE EXCEPTION 'Esta referencia bancaria ya está registrada' USING ERRCODE='23505';
        END IF;
      END IF;
      RETURN NEW;
    END; $$;
    CREATE TRIGGER vouchers_reference_guard BEFORE INSERT ON vouchers
      FOR EACH ROW EXECUTE FUNCTION guard_new_voucher_reference();
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    DROP TRIGGER vouchers_reference_guard ON vouchers;
    DROP FUNCTION guard_new_voucher_reference();
    DROP TABLE notification_automation_runs;
    DROP TABLE receipt_notification_outbox;
    ALTER TABLE notification_logs DROP COLUMN receipt_key, DROP COLUMN delivery_id;
    DROP TABLE notification_deliveries;
    DROP TABLE whatsapp_delivery_events;
    ALTER TABLE whatsapp_receipt_intakes DROP COLUMN processing_attempts, DROP COLUMN processing_lease_until,
      DROP COLUMN next_processing_at, DROP COLUMN processing_error, DROP COLUMN processing_alerted_at;
  `);
}
