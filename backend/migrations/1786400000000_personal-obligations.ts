import { MigrationInterface, QueryRunner } from 'typeorm';

export class PersonalObligations1786400000000 implements MigrationInterface {
  name = 'PersonalObligations1786400000000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS personal_obligations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
      category_id uuid REFERENCES personal_categories(id) ON DELETE SET NULL, kind varchar(16) NOT NULL DEFAULT 'expense' CHECK (kind IN ('income','expense')),
      frequency varchar(16) NOT NULL CHECK (frequency IN ('one_time','weekly','monthly','yearly')), amount numeric(12,2) NOT NULL CHECK (amount > 0),
      description varchar(255) NOT NULL, due_on date NOT NULL, day_of_month smallint, day_of_week smallint,
      remind_after timestamptz, is_active boolean NOT NULL DEFAULT true, created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31), CHECK (day_of_week IS NULL OR day_of_week BETWEEN 0 AND 6)
    )`);
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS personal_obligation_payments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), obligation_id uuid NOT NULL REFERENCES personal_obligations(id) ON DELETE RESTRICT,
      transaction_id uuid NOT NULL REFERENCES personal_transactions(id) ON DELETE RESTRICT, due_on date NOT NULL, amount numeric(12,2) NOT NULL,
      paid_at timestamptz NOT NULL DEFAULT now(), UNIQUE(obligation_id, due_on)
    )`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_personal_obligations_user_active ON personal_obligations(user_id, is_active, due_on)`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS personal_obligation_payments');
    await queryRunner.query('DROP TABLE IF EXISTS personal_obligations');
  }
}
