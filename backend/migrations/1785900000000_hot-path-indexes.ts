import { MigrationBuilder } from 'node-pg-migrate';

// Índices para consultas calientes que hoy hacen seq scan. En Postgres las FK NO crean
// índice automáticamente, así que varias columnas muy consultadas quedaron sin uno. Todos
// aditivos (CREATE INDEX IF NOT EXISTS) -- no cambian datos ni comportamiento, solo el plan
// de ejecución. Las tablas de una caja son chicas hoy, pero estas consultas corren en el
// camino caliente (cada recibo, cada reporte de recaudación, cada operación de préstamo) y
// el costo crece linealmente con los datos.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        -- Chequeo de comprobante duplicado (applyVoucherWithClient) + el filtro de
        -- "disponibles" en receipt-review: corre en CADA comprobante entrante. Parcial:
        -- solo importan las filas con transaction_id.
        CREATE INDEX IF NOT EXISTS idx_vouchers_transaction_id
            ON vouchers(transaction_id) WHERE transaction_id IS NOT NULL;

        -- getVouchersByGroup / recaudación por grupo.
        CREATE INDEX IF NOT EXISTS idx_vouchers_group ON vouchers(group_id);

        -- voucher_allocations se suma/joinea en TODA consulta de recaudación
        -- (getGlobalCollections, getMonthlyMetrics, getLiquidity...) por charge_id, y en
        -- las reversas por voucher_id. Son probablemente los índices más calientes que
        -- faltaban -- FK sin índice.
        CREATE INDEX IF NOT EXISTS idx_voucher_allocations_charge ON voucher_allocations(charge_id);
        CREATE INDEX IF NOT EXISTS idx_voucher_allocations_voucher ON voucher_allocations(voucher_id);

        -- Cada operación de préstamo (waiveLoanInterest, consolidateLoanCapital,
        -- restructureLoan, notifyLoanPlan) filtra charges por loan_id. Parcial: la mayoría
        -- de los cargos (cuotas, agasajos) no tienen loan_id.
        CREATE INDEX IF NOT EXISTS idx_charges_loan ON charges(loan_id) WHERE loan_id IS NOT NULL;

        -- getChargesByUser y las vistas del socio filtran charges por user_id solo; el
        -- UNIQUE(group_id,user_id,period,type) encabeza por group_id, así que no cubre esto.
        CREATE INDEX IF NOT EXISTS idx_charges_user ON charges(user_id);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_charges_user;
        DROP INDEX IF EXISTS idx_charges_loan;
        DROP INDEX IF EXISTS idx_voucher_allocations_voucher;
        DROP INDEX IF EXISTS idx_voucher_allocations_charge;
        DROP INDEX IF EXISTS idx_vouchers_group;
        DROP INDEX IF EXISTS idx_vouchers_transaction_id;
    `);
}
