import { MigrationBuilder } from 'node-pg-migrate';

// Auditoría de liquidaciones (panel de Suspensión, Fase 4): registra cada vez que
// se compensa el ahorro (fee/agasajo pagados) de un socio contra sus deudas
// pendientes reasignando voucher_allocations existentes -- ver
// ChargesService.settleMemberSavings. No se crea dinero nuevo, solo se
// reclasifica; esta tabla es el rastro de auditoría de esa reclasificación,
// análoga a voucher_deletions pero con semántica propia (no es un borrado).
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS member_settlements (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            applied_amount NUMERIC(10,2) NOT NULL,
            favor_before NUMERIC(10,2) NOT NULL,
            debt_before NUMERIC(10,2) NOT NULL,
            net_after NUMERIC(10,2) NOT NULL,
            settled_by TEXT,
            settled_at TIMESTAMP DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_member_settlements_group_user ON member_settlements(group_id, user_id, settled_at DESC);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`DROP TABLE IF EXISTS member_settlements;`);
}
