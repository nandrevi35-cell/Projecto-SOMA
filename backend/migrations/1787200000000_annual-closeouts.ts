import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    CREATE TABLE annual_closeouts (
      group_id UUID NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
      year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
      agasajo_mode TEXT NOT NULL DEFAULT 'none' CHECK (agasajo_mode IN ('none', 'all', 'selected')),
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'frozen')),
      snapshot JSONB,
      frozen_at TIMESTAMPTZ,
      frozen_by UUID REFERENCES users(id) ON DELETE SET NULL,
      updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (group_id, year)
    );
    CREATE TABLE annual_closeout_agasajo_members (
      group_id UUID NOT NULL,
      year INTEGER NOT NULL,
      user_id UUID NOT NULL REFERENCES users(id),
      PRIMARY KEY (group_id, year, user_id),
      FOREIGN KEY (group_id, year) REFERENCES annual_closeouts(group_id, year) ON DELETE CASCADE
    );
    CREATE TABLE annual_closeout_payouts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      group_id UUID NOT NULL,
      year INTEGER NOT NULL,
      user_id UUID NOT NULL REFERENCES users(id),
      amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
      fee_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
      interest_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (interest_amount >= 0),
      agasajo_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (agasajo_amount >= 0),
      paid_at TIMESTAMPTZ NOT NULL,
      method TEXT NOT NULL CHECK (method IN ('cash', 'transfer', 'other')),
      reference TEXT NOT NULL,
      idempotency_key UUID NOT NULL,
      created_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      reversed_at TIMESTAMPTZ,
      reversed_by UUID REFERENCES users(id) ON DELETE SET NULL,
      reversal_reason TEXT,
      FOREIGN KEY (group_id, year) REFERENCES annual_closeouts(group_id, year),
      CONSTRAINT annual_payout_components_match CHECK (amount = fee_amount + interest_amount + agasajo_amount),
      UNIQUE (group_id, idempotency_key)
    );
    CREATE INDEX annual_closeout_payouts_group_year_date
      ON annual_closeout_payouts(group_id, year, paid_at);
    CREATE INDEX annual_closeout_payouts_member
      ON annual_closeout_payouts(group_id, year, user_id);
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM annual_closeout_payouts) THEN
        RAISE EXCEPTION 'No se puede retirar la migración: existen entregas de dinero registradas';
      END IF;
    END $$;
    DROP TABLE IF EXISTS annual_closeout_payouts;
    DROP TABLE IF EXISTS annual_closeout_agasajo_members;
    DROP TABLE IF EXISTS annual_closeouts;
  `);
}
