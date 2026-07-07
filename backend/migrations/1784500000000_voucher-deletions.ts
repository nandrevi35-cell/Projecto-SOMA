import { MigrationBuilder } from 'node-pg-migrate';

// Borrar un voucher ya aplicado hoy es un DELETE físico sin ningún rastro de quién lo
// borró ni por qué (Fase 8E). Se agrega una tabla de auditoría con snapshot de los
// datos relevantes -- el voucher en sí se sigue borrando (es la única forma de
// revertir los cargos asociados que ya existía), pero ahora queda registro.
// deleted_by es TEXT (no FK a users) por el mismo motivo que dismissed_by en la Fase
// 9B: el login de admin es un usuario hardcodeado por env vars, no una fila real.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS voucher_deletions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            voucher_id UUID NOT NULL,
            group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            amount NUMERIC(10,2),
            reason TEXT NOT NULL,
            deleted_by TEXT,
            deleted_at TIMESTAMP DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_voucher_deletions_group ON voucher_deletions(group_id, deleted_at DESC);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS voucher_deletions;
    `);
}
