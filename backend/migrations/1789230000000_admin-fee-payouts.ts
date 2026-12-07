import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Pago mensual de la gestión al administrador (docs/pago-de-gestion.md).
 *
 * El día después del vencimiento de la gestión, SOMA liquida la gestión de ese mes: lo que los
 * socios pagaron y, por quien no pagó, un ANTICIPO que se toma de su ahorro (cuota, luego
 * agasajo) o, si no alcanza, del grupo (Fondo SOMA / caja). El total sale del grupo y entra como
 * ingreso en la cuenta personal del administrador.
 *
 * admin_fee_payouts       → una liquidación (grupo + mes) con su ingreso personal.
 * admin_fee_payout_items  → cada cargo de gestión liquidado y de dónde salió lo que faltaba.
 *                           Un cargo se liquida una sola vez (índice único sin revertir).
 * admin_fee_advances      → VISTA: el anticipo que sigue abierto de cada cargo liquidado. No se
 *                           guarda: es lo que aún falta pagar de esa gestión. Cuando el socio la
 *                           paga, primero vuelve su ahorro de cuota, luego el de agasajo y al
 *                           final lo que puso el grupo. Cualquier faltante mayor a lo anticipado
 *                           (p. ej. se borró un comprobante después del corte) lo cubre el grupo.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS admin_fee_payouts (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID NOT NULL REFERENCES savings_groups(id) ON DELETE RESTRICT,
            period VARCHAR(7) NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
            recipient_user_id UUID NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
            total NUMERIC(12,2) NOT NULL CHECK (total > 0),
            paid_total NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (paid_total >= 0),
            covered_savings NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (covered_savings >= 0),
            covered_fund NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (covered_fund >= 0),
            personal_transaction_id UUID UNIQUE REFERENCES personal_transactions(id) ON DELETE RESTRICT,
            paid_on DATE NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_by TEXT NOT NULL,
            reversed_at TIMESTAMPTZ,
            reversed_by TEXT,
            reverse_reason TEXT,
            CHECK (total = paid_total + covered_savings + covered_fund),
            CHECK ((reversed_at IS NULL) = (reversed_by IS NULL))
        );
        CREATE INDEX IF NOT EXISTS admin_fee_payouts_group_idx ON admin_fee_payouts (group_id, period);

        CREATE TABLE IF NOT EXISTS admin_fee_payout_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            payout_id UUID NOT NULL REFERENCES admin_fee_payouts(id) ON DELETE RESTRICT,
            group_id UUID NOT NULL REFERENCES savings_groups(id) ON DELETE RESTRICT,
            charge_id UUID NOT NULL REFERENCES charges(id) ON DELETE RESTRICT,
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
            amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
            paid_before NUMERIC(12,2) NOT NULL CHECK (paid_before >= 0),
            from_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (from_fee >= 0),
            from_agasajo NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (from_agasajo >= 0),
            from_fund NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (from_fund >= 0),
            reversed_at TIMESTAMPTZ,
            CHECK (amount = paid_before + from_fee + from_agasajo + from_fund)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS admin_fee_payout_items_charge_active
            ON admin_fee_payout_items (charge_id) WHERE reversed_at IS NULL;
        CREATE INDEX IF NOT EXISTS admin_fee_payout_items_payout_idx ON admin_fee_payout_items (payout_id);
        CREATE INDEX IF NOT EXISTS admin_fee_payout_items_member_idx ON admin_fee_payout_items (group_id, user_id);

        CREATE OR REPLACE VIEW admin_fee_advances AS
        SELECT i.id AS item_id, i.payout_id, i.group_id, i.user_id, i.charge_id,
               d.deficit,
               (d.deficit - a.agasajo_out - f.fee_out)::numeric(12,2) AS fund_out,
               a.agasajo_out::numeric(12,2) AS agasajo_out,
               f.fee_out::numeric(12,2) AS fee_out
          FROM admin_fee_payout_items i
          JOIN charges c ON c.id = i.charge_id
          CROSS JOIN LATERAL (SELECT GREATEST(0, c.amount - GREATEST(0, COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)))::numeric(12,2) AS deficit) d
          CROSS JOIN LATERAL (SELECT LEAST(d.deficit, i.from_fund) AS fund_first) ff
          CROSS JOIN LATERAL (SELECT LEAST(d.deficit - ff.fund_first, i.from_agasajo) AS agasajo_out) a
          CROSS JOIN LATERAL (SELECT LEAST(d.deficit - ff.fund_first - a.agasajo_out, i.from_fee) AS fee_out) f
         WHERE i.reversed_at IS NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP VIEW IF EXISTS admin_fee_advances;
        DROP TABLE IF EXISTS admin_fee_payout_items;
        DROP TABLE IF EXISTS admin_fee_payouts;
    `);
}
