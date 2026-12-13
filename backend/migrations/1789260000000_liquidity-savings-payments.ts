import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Pagar un egreso no oficial con el ahorro de un socio (docs/pago-de-egreso-con-ahorro.md).
 *
 * Un abono con `savings_user_id` no trae dinero a la caja: se descuenta del ahorro de cuota que
 * ese socio recibe en el cierre del ciclo. La caja (loadGroupCash, Resumen, estado de cuenta) lo
 * excluye y el cierre lo resta de su `feeRefund`. Columna nueva y nula: el código anterior sigue
 * funcionando con ella, así que se puede aplicar antes del deploy.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE liquidity_movement_payments
            ADD COLUMN IF NOT EXISTS savings_user_id UUID REFERENCES users(id),
            ADD COLUMN IF NOT EXISTS created_by TEXT;
        CREATE INDEX IF NOT EXISTS idx_liquidity_payments_savings_user
            ON liquidity_movement_payments (savings_user_id) WHERE savings_user_id IS NOT NULL;
        COMMENT ON COLUMN liquidity_movement_payments.savings_user_id IS
            'Socio que pagó este abono con su ahorro de cuota: no entra efectivo, se descuenta de su entrega del cierre';
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_liquidity_payments_savings_user;
        ALTER TABLE liquidity_movement_payments DROP COLUMN IF EXISTS created_by, DROP COLUMN IF EXISTS savings_user_id;
    `);
}
