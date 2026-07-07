import { MigrationBuilder } from 'node-pg-migrate';

// Rol "administrador del grupo" (Fase 8C) -- asignable a cualquier miembro ya
// existente, en vez de un número de WhatsApp fijo por variable de entorno. La tabla
// group_members ya tiene PK compuesta (group_id, user_id), así que el rol queda
// naturalmente scoped a un miembro dentro de un grupo específico (la misma persona
// puede ser admin en un grupo y miembro normal en otro).
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE group_members ADD COLUMN IF NOT EXISTS is_group_admin BOOLEAN NOT NULL DEFAULT false;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE group_members DROP COLUMN IF EXISTS is_group_admin;
    `);
}
