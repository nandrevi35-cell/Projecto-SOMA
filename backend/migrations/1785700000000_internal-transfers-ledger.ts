import { MigrationBuilder } from 'node-pg-migrate';

// Panel de Suspensión, nivel 2: settleMemberSavings/settleFamilySavings liquidaban ahorro
// contra deuda partiendo y reasignando filas reales de voucher_allocations -- eso alteraba
// retroactivamente qué cubría un comprobante ya emitido, y podía reabrir un mes ya cerrado si
// el cargo-fuente no se agotaba del todo. Este ledger reemplaza esa mutación: un traspaso queda
// registrado como una fila propia (from_charge/to_charge/amount) sin tocar voucher_allocations
// ni el cargo-fuente -- el "ahorro reclamable" de una cuota pagada se calcula restando lo ya
// transferido desde ella, nunca mutando su paid_amount/status. Mismo shape de columnas que
// voucher_allocations (amount, fine_amount, charge_id, created_at) para poder sumarse con el
// mismo patrón en getGlobalCollections/getMonthlyMetrics/getInterestDistribution/getLiquidity.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE internal_transfers (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            action_id UUID REFERENCES member_action_log(id) ON DELETE SET NULL,
            from_charge_id UUID REFERENCES charges(id) ON DELETE SET NULL,
            to_charge_id UUID REFERENCES charges(id) ON DELETE SET NULL,
            from_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            from_type VARCHAR(20) NOT NULL,
            to_type VARCHAR(20) NOT NULL,
            amount NUMERIC(10,2) NOT NULL,
            fine_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            date TIMESTAMP NOT NULL,
            created_at TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX idx_internal_transfers_group ON internal_transfers(group_id);
        CREATE INDEX idx_internal_transfers_from_charge ON internal_transfers(from_charge_id);
        CREATE INDEX idx_internal_transfers_to_charge ON internal_transfers(to_charge_id);
    `);

    // fine_exempt solo marcaba cuotas reabiertas por la liquidación vieja (finalizeSource en
    // settleMemberSavings) para que checkOverdue no les calculara una multa fantasma. Con el
    // ledger el cargo-fuente nunca se vuelve a tocar, así que esa reapertura ya no puede
    // ocurrir y la columna queda sin ningún código que la ponga en true. Verificado 0 filas
    // afectadas en producción antes de este drop.
    pgm.sql(`ALTER TABLE charges DROP COLUMN IF EXISTS fine_exempt;`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE charges ADD COLUMN fine_exempt BOOLEAN NOT NULL DEFAULT false;
        DROP TABLE IF EXISTS internal_transfers;
    `);
}
