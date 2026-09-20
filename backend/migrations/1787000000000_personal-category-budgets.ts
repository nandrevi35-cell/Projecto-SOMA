import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    CREATE TABLE personal_category_budgets (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
      category_id UUID NOT NULL REFERENCES personal_categories(id) ON DELETE RESTRICT,
      period CHAR(7) NOT NULL CHECK (period ~ '^\\d{4}-\\d{2}$'),
      amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
      created_by VARCHAR(100) NOT NULL,
      updated_by VARCHAR(100) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, category_id, period)
    );
    CREATE INDEX idx_personal_category_budgets_user_period
      ON personal_category_budgets(user_id, period);
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP TABLE IF EXISTS personal_category_budgets;');
}
