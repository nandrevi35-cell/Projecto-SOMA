import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    CREATE TABLE interest_simulation_adjustments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      group_id UUID NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
      target VARCHAR(16) NOT NULL CHECK (target IN ('collected', 'planned')),
      amount NUMERIC(14,2) NOT NULL CHECK (amount <> 0),
      description TEXT NOT NULL,
      effective_date DATE NOT NULL,
      created_by VARCHAR(100) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX idx_interest_simulation_adjustments_group_date
      ON interest_simulation_adjustments(group_id, effective_date);
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP TABLE IF EXISTS interest_simulation_adjustments;');
}
