import { MigrationBuilder } from 'node-pg-migrate';

// Panel de Suspensión (Fase 5): registro genérico de auditoría + deshacer para
// las 3 acciones mutables del panel (eliminar aportes pendientes, condonar
// interés, liquidar con ahorro). `snapshot` guarda todo lo necesario para
// revertir la acción con precisión -- forma propia según `action_type`, ver
// ChargesService.undoMemberAction. Una sola tabla en vez de una por acción
// para poder listar "qué se hizo con este socio" en un solo lugar.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS member_action_log (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            action_type VARCHAR(30) NOT NULL,
            snapshot JSONB NOT NULL,
            performed_by TEXT,
            performed_at TIMESTAMP DEFAULT NOW(),
            undone_at TIMESTAMP NULL,
            undone_by TEXT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_member_action_log_group_user ON member_action_log(group_id, user_id, performed_at DESC);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`DROP TABLE IF EXISTS member_action_log;`);
}
