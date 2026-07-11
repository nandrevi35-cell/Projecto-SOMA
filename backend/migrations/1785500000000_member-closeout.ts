import { MigrationBuilder } from 'node-pg-migrate';

// Cierre de cuenta de socio (diseño fresco, no reutiliza el esquema del Suspension
// panel eliminado en 1785400000000). "Socio cerrado" no es una columna en
// group_members -- se DERIVA de la existencia de una fila member_closures con
// status='active' (evita un booleano que pueda desincronizarse del historial).
//
// internal_transfers es el ledger de traspaso interno: reclasifica recaudación de un
// cargo de ahorro (fee/agasajo, ya pagado) hacia un cargo de deuda (loan_interest/
// loan_capital/adminFee/fee de otro socio) SIN crear un voucher_allocation nuevo y
// SIN tocar el cargo origen -- así el mes de origen nunca se reabre. Todo cómputo de
// recaudación/liquidez/interés debe sumar este ledger igual que suma
// voucher_allocations (ver charges.service.ts).
//
// charges.status admite el valor lógico 'omitted' por convención (columna ya es
// VARCHAR, no requiere migración de esquema) -- cargos futuros que un cierre decide
// no seguir cobrando (aporte/agasajo/interés futuros).
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS member_closures (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id UUID REFERENCES users(id) ON DELETE CASCADE,
            closeout_month VARCHAR(7) NOT NULL,
            statement JSONB NOT NULL,
            snapshot JSONB NOT NULL,
            total_charged NUMERIC(10,2) NOT NULL DEFAULT 0,
            total_omitted NUMERIC(10,2) NOT NULL DEFAULT 0,
            total_settled NUMERIC(10,2) NOT NULL DEFAULT 0,
            net_balance NUMERIC(10,2) NOT NULL DEFAULT 0,
            status VARCHAR(20) NOT NULL DEFAULT 'active',
            performed_by TEXT,
            performed_at TIMESTAMP DEFAULT NOW(),
            reversed_at TIMESTAMP NULL,
            reversed_by TEXT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_member_closures_group_user
            ON member_closures(group_id, user_id, performed_at DESC);

        -- Un socio solo puede tener UN cierre activo a la vez -- evita ambigüedad de
        -- cuál snapshot/ledger es la fuente de verdad si se intentara cerrar dos veces.
        CREATE UNIQUE INDEX IF NOT EXISTS idx_member_closures_one_active
            ON member_closures(group_id, user_id)
            WHERE status = 'active';

        CREATE TABLE IF NOT EXISTS internal_transfers (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
            closure_id UUID REFERENCES member_closures(id) ON DELETE CASCADE,
            from_charge_id UUID REFERENCES charges(id) ON DELETE SET NULL,
            to_charge_id UUID REFERENCES charges(id) ON DELETE SET NULL,
            from_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            from_type VARCHAR(20) NOT NULL,
            to_type VARCHAR(20) NOT NULL,
            amount NUMERIC(10,2) NOT NULL,
            date TIMESTAMP NOT NULL DEFAULT NOW(),
            created_at TIMESTAMP DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_internal_transfers_closure ON internal_transfers(closure_id);
        CREATE INDEX IF NOT EXISTS idx_internal_transfers_group ON internal_transfers(group_id, date);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS internal_transfers;
        DROP TABLE IF EXISTS member_closures;
    `);
}
