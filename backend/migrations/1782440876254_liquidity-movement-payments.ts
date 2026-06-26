import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS liquidity_movement_payments (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            movement_id UUID NOT NULL REFERENCES liquidity_movements(id) ON DELETE CASCADE,
            amount NUMERIC(10,2) NOT NULL,
            paid_at TIMESTAMP NOT NULL DEFAULT NOW(),
            created_at TIMESTAMP DEFAULT NOW()
        );

        -- Backfill: lo que ya está pagado hoy en egresos existentes no tiene fecha de pago real
        -- registrada (paid_amount siempre fue un acumulado sin historial). Se asigna como "pagado
        -- ahora" para que el corte mensual lo recupere en el mes en que se aplica este cambio,
        -- en vez de inventar una fecha histórica que no existe.
        INSERT INTO liquidity_movement_payments (movement_id, amount, paid_at)
        SELECT id, paid_amount, NOW()
        FROM liquidity_movements
        WHERE type = 'out' AND paid_amount > 0;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS liquidity_movement_payments;
    `);
}
