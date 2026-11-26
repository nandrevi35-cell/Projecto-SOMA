import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Bolsas de capital, ahorro extra y actividades como inversión (docs/ahorro-extra.md).
 *
 * - capital_fundings: cómo quedó financiado cada préstamo o actividad, por socio y bolsa
 *   (cuota, agasajo, extra) o por el Fondo SOMA (user_id NULL). Se escribe una vez, en la
 *   transacción que crea el préstamo/la actividad, y nunca se modifica: sus porcentajes
 *   reparten todo lo que se cobre después. Solo existe para grupos del ciclo 2027+.
 * - charges.activity_id: hasta hoy un cargo de actividad solo se ligaba a su actividad por el
 *   texto de `notes` ("... - Actividad <uuid>"); las bolsas necesitan sumar lo cobrado por
 *   actividad, así que se guarda el id (y se rellena desde las notas en los cargos viejos).
 * - extra_activity_sales: ventas de una actividad a personas de fuera del grupo. Se revierten
 *   (reversed_at), nunca se borran.
 * - extra_savings_withdrawals / _deliveries: retiros de ahorro extra (solicitud → aprobación →
 *   entregas en los días de corte). Una sola solicitud abierta por socio y grupo.
 *
 * Los depósitos de ahorro extra no necesitan tabla: son cargos `extra_savings` pagados con un
 * comprobante normal (charges.type es VARCHAR sin CHECK).
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS capital_fundings (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id uuid NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
            loan_id uuid REFERENCES loans(id) ON DELETE CASCADE,
            activity_id uuid REFERENCES extra_activities(id) ON DELETE CASCADE,
            user_id uuid REFERENCES users(id),
            bucket varchar(10) NOT NULL CHECK (bucket IN ('fee', 'agasajo', 'extra', 'soma')),
            amount numeric(12,2) NOT NULL CHECK (amount > 0),
            created_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT capital_fundings_one_venture CHECK ((loan_id IS NULL) <> (activity_id IS NULL)),
            CONSTRAINT capital_fundings_soma_check CHECK ((bucket = 'soma') = (user_id IS NULL))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_capital_fundings_loan
            ON capital_fundings (loan_id, COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid), bucket)
            WHERE loan_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_capital_fundings_activity
            ON capital_fundings (activity_id, COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid), bucket)
            WHERE activity_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_capital_fundings_group ON capital_fundings (group_id);
        CREATE INDEX IF NOT EXISTS idx_capital_fundings_user ON capital_fundings (user_id) WHERE user_id IS NOT NULL;

        ALTER TABLE charges ADD COLUMN IF NOT EXISTS activity_id uuid REFERENCES extra_activities(id);
        UPDATE charges c
           SET activity_id = (substring(c.notes FROM 'Actividad ([0-9a-fA-F-]{36})'))::uuid
         WHERE c.type = 'extra_activity'
           AND c.activity_id IS NULL
           AND c.notes ~ 'Actividad [0-9a-fA-F-]{36}'
           AND EXISTS (SELECT 1 FROM extra_activities ea
                       WHERE ea.id = (substring(c.notes FROM 'Actividad ([0-9a-fA-F-]{36})'))::uuid);
        CREATE INDEX IF NOT EXISTS idx_charges_activity ON charges (activity_id) WHERE activity_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS extra_activity_sales (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            activity_id uuid NOT NULL REFERENCES extra_activities(id),
            group_id uuid NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
            amount numeric(12,2) NOT NULL CHECK (amount > 0),
            sold_at timestamptz NOT NULL,
            buyer_note varchar(300),
            reference varchar(200),
            idempotency_key varchar(100) UNIQUE,
            created_by varchar(100),
            created_at timestamptz NOT NULL DEFAULT now(),
            reversed_at timestamptz,
            reversed_reason varchar(300),
            reversed_by varchar(100),
            CONSTRAINT extra_activity_sales_reversal_check CHECK ((reversed_at IS NULL) = (reversed_reason IS NULL))
        );
        CREATE INDEX IF NOT EXISTS idx_extra_activity_sales_activity ON extra_activity_sales (activity_id);
        CREATE INDEX IF NOT EXISTS idx_extra_activity_sales_group ON extra_activity_sales (group_id);

        CREATE TABLE IF NOT EXISTS extra_savings_withdrawals (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id uuid NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id uuid NOT NULL REFERENCES users(id),
            requested_amount numeric(12,2) NOT NULL CHECK (requested_amount > 0),
            approved_amount numeric(12,2) CHECK (approved_amount > 0),
            status varchar(12) NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'delivered', 'rejected', 'cancelled')),
            reason varchar(500),
            decision_note varchar(500),
            created_at timestamptz NOT NULL DEFAULT now(),
            decided_at timestamptz,
            decided_by varchar(100),
            closed_at timestamptz,
            CONSTRAINT extra_savings_withdrawals_approved_check
                CHECK (status NOT IN ('approved', 'delivered') OR approved_amount IS NOT NULL),
            CONSTRAINT extra_savings_withdrawals_approved_le_requested
                CHECK (approved_amount IS NULL OR approved_amount <= requested_amount),
            CONSTRAINT extra_savings_withdrawals_rejected_note
                CHECK (status <> 'rejected' OR decision_note IS NOT NULL)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_extra_savings_withdrawals_open
            ON extra_savings_withdrawals (group_id, user_id) WHERE status IN ('pending', 'approved');
        CREATE INDEX IF NOT EXISTS idx_extra_savings_withdrawals_group
            ON extra_savings_withdrawals (group_id, status, created_at DESC);

        CREATE TABLE IF NOT EXISTS extra_savings_withdrawal_deliveries (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            withdrawal_id uuid NOT NULL REFERENCES extra_savings_withdrawals(id),
            group_id uuid NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id uuid NOT NULL REFERENCES users(id),
            amount numeric(12,2) NOT NULL CHECK (amount > 0),
            delivered_at timestamptz NOT NULL DEFAULT now(),
            method varchar(10) NOT NULL CHECK (method IN ('cash', 'transfer', 'other')),
            reference varchar(200),
            idempotency_key varchar(100) UNIQUE,
            created_by varchar(100),
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_extra_savings_deliveries_group ON extra_savings_withdrawal_deliveries (group_id, user_id);
        CREATE INDEX IF NOT EXISTS idx_extra_savings_deliveries_withdrawal ON extra_savings_withdrawal_deliveries (withdrawal_id);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS extra_savings_withdrawal_deliveries;
        DROP TABLE IF EXISTS extra_savings_withdrawals;
        DROP TABLE IF EXISTS extra_activity_sales;
        DROP INDEX IF EXISTS idx_charges_activity;
        ALTER TABLE charges DROP COLUMN IF EXISTS activity_id;
        DROP TABLE IF EXISTS capital_fundings;
    `);
}
