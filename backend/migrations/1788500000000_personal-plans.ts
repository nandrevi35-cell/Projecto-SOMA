import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Planificación personal: gastos e ingresos que el usuario PREVÉ para una fecha. No mueven el
 * saldo real; solo cuando se marcan como cumplidos se crea el `personal_transactions` real y se
 * enlaza en `transaction_id`. Cuentan solo dinero personal (nunca el capital de grupos vinculados).
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`CREATE TABLE IF NOT EXISTS personal_plans (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
      category_id uuid REFERENCES personal_categories(id) ON DELETE SET NULL,
      kind varchar(16) NOT NULL CHECK (kind IN ('income','expense')),
      amount numeric(12,2) NOT NULL CHECK (amount > 0),
      planned_on date NOT NULL,
      description varchar(255) NOT NULL,
      notes text,
      status varchar(16) NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','completed','cancelled')),
      transaction_id uuid UNIQUE REFERENCES personal_transactions(id) ON DELETE RESTRICT,
      completed_at timestamptz, completed_by varchar(100),
      cancelled_at timestamptz, cancelled_by varchar(100),
      created_by varchar(100), updated_by varchar(100),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((status = 'completed') = (transaction_id IS NOT NULL))
    )`);
    pgm.sql(`CREATE INDEX IF NOT EXISTS idx_personal_plans_user_status ON personal_plans(user_id, status, planned_on)`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('DROP TABLE IF EXISTS personal_plans');
}
