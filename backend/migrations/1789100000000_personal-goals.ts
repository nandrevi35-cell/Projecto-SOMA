import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Metas de ahorro de la gestión personal ("quiero juntar $600 para marzo"). Apartar dinero para una
 * meta NO lo saca de la cuenta: sigue en el saldo personal y sigue ganando interés; solo queda
 * reservado. Lo apartado de una meta es Σ aportes − Σ retiros de `personal_goal_movements`, nunca
 * se guarda. Archivar una meta libera lo que tenía (con un retiro registrado) y la oculta.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`CREATE TABLE IF NOT EXISTS personal_goals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
      name varchar(80) NOT NULL,
      target_amount numeric(14,2) NOT NULL CHECK (target_amount > 0),
      target_on date,
      status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
      archived_at timestamptz, archived_by varchar(100),
      created_by varchar(100), updated_by varchar(100),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((status = 'archived') = (archived_at IS NOT NULL))
    )`);
    pgm.sql(`CREATE INDEX IF NOT EXISTS idx_personal_goals_user_status ON personal_goals(user_id, status)`);
    pgm.sql(`CREATE TABLE IF NOT EXISTS personal_goal_movements (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      goal_id uuid NOT NULL REFERENCES personal_goals(id) ON DELETE RESTRICT,
      user_id uuid NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
      kind varchar(16) NOT NULL CHECK (kind IN ('deposit','withdrawal')),
      amount numeric(14,2) NOT NULL CHECK (amount > 0),
      moved_on date NOT NULL,
      note varchar(255),
      created_by varchar(100),
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    pgm.sql(`CREATE INDEX IF NOT EXISTS idx_personal_goal_movements_goal ON personal_goal_movements(goal_id, created_at)`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('DROP TABLE IF EXISTS personal_goal_movements');
    pgm.sql('DROP TABLE IF EXISTS personal_goals');
}
