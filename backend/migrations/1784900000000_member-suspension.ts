import { MigrationBuilder } from 'node-pg-migrate';

// Suspensión de socio: hoy no hay forma de "dar de baja" a un socio sin borrar su
// fila de group_members (lo que deja charges/loans huérfanos apuntando a un
// user_id sin membresía). Este estado permite marcar al socio como suspendido sin
// perder su historial, y sirve de freno explícito para que generación de cuotas y
// notificaciones lo excluyan (ver generateFees en groups.service.ts y
// resolveMessages en notification-automation.service.ts).
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE group_members
            ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'active',
            ADD COLUMN suspended_at TIMESTAMP NULL,
            ADD COLUMN suspended_reason TEXT NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE group_members
            DROP COLUMN IF EXISTS status,
            DROP COLUMN IF EXISTS suspended_at,
            DROP COLUMN IF EXISTS suspended_reason;
    `);
}
