import { MigrationBuilder } from 'node-pg-migrate';

// Elimina por completo el esquema del panel de Suspensión (a pedido explícito del
// admin): estado de suspensión de socio, condonación de interés, liquidación de
// ahorro contra deuda, y el mecanismo de deshacer. Verificado antes de escribir esta
// migración que no hay filas afectadas en producción (0 con status='suspended',
// 0 con interest_waived=true, 0 con fine_exempt=true) -- es un borrado limpio, sin
// datos que reconciliar.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE group_members DROP COLUMN IF EXISTS status;
        ALTER TABLE group_members DROP COLUMN IF EXISTS suspended_at;
        ALTER TABLE group_members DROP COLUMN IF EXISTS suspended_reason;
        ALTER TABLE charges DROP COLUMN IF EXISTS interest_waived;
        ALTER TABLE charges DROP COLUMN IF EXISTS fine_exempt;
        DROP TABLE IF EXISTS member_settlements;
        DROP TABLE IF EXISTS member_action_log;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE group_members ADD COLUMN status VARCHAR(20) DEFAULT 'active';
        ALTER TABLE group_members ADD COLUMN suspended_at TIMESTAMP NULL;
        ALTER TABLE group_members ADD COLUMN suspended_reason TEXT NULL;
        ALTER TABLE charges ADD COLUMN interest_waived BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE charges ADD COLUMN fine_exempt BOOLEAN NOT NULL DEFAULT false;
        CREATE TABLE member_settlements (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            applied_amount NUMERIC NOT NULL,
            favor_before NUMERIC NOT NULL,
            debt_before NUMERIC NOT NULL,
            net_after NUMERIC NOT NULL,
            settled_by TEXT,
            settled_at TIMESTAMP DEFAULT NOW()
        );
        CREATE TABLE member_action_log (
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
        CREATE INDEX idx_member_action_log_group_user ON member_action_log(group_id, user_id, performed_at DESC);
    `);
}
