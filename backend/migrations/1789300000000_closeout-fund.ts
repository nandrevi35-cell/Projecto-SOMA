import type { MigrationBuilder } from 'node-pg-migrate';

/**
 * Fondo del cierre (docs/fondo-del-cierre.md): con el cierre aprobado, lo que le toca a cada socio
 * es su fondo. La administración puede descontar de él para pagar valores pendientes (préstamo,
 * gestión, multas…) suyos o de otra persona del grupo, y al final transfiere el resto.
 *
 * Un descuento es una entrega `method = 'fund'` (el dinero sale del cierre) ligada al comprobante
 * interno que paga esos cargos (el mismo dinero entra a la caja): la caja no cambia y el libro
 * de integridad sigue igual. Revertir el descuento borra ese comprobante y reabre los cargos.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE annual_closeout_payouts DROP CONSTRAINT IF EXISTS annual_closeout_payouts_method_check;
        ALTER TABLE annual_closeout_payouts ADD CONSTRAINT annual_closeout_payouts_method_check
            CHECK (method IN ('cash', 'transfer', 'other', 'fund'));
        ALTER TABLE annual_closeout_payouts
            ADD COLUMN IF NOT EXISTS voucher_id UUID REFERENCES vouchers(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS beneficiary_user_id UUID REFERENCES users(id);
        CREATE UNIQUE INDEX IF NOT EXISTS annual_closeout_payouts_voucher_idx
            ON annual_closeout_payouts (voucher_id) WHERE voucher_id IS NOT NULL;
        ALTER TABLE annual_closeout_payouts DROP CONSTRAINT IF EXISTS annual_closeout_fund_voucher;
        ALTER TABLE annual_closeout_payouts ADD CONSTRAINT annual_closeout_fund_voucher
            CHECK (method <> 'fund' OR reversed_at IS NOT NULL OR voucher_id IS NOT NULL);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE annual_closeout_payouts DROP CONSTRAINT IF EXISTS annual_closeout_fund_voucher;
        DROP INDEX IF EXISTS annual_closeout_payouts_voucher_idx;
        ALTER TABLE annual_closeout_payouts DROP COLUMN IF EXISTS beneficiary_user_id, DROP COLUMN IF EXISTS voucher_id;
        ALTER TABLE annual_closeout_payouts DROP CONSTRAINT IF EXISTS annual_closeout_payouts_method_check;
        ALTER TABLE annual_closeout_payouts ADD CONSTRAINT annual_closeout_payouts_method_check
            CHECK (method IN ('cash', 'transfer', 'other'));
    `);
}
