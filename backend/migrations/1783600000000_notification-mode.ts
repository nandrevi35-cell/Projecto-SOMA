import { MigrationBuilder } from 'node-pg-migrate';

// Permite que las notificaciones de un dependiente se enruten a su cabeza de familia.
// No es automático por tener family_head_id asignado (muchas veces ese vínculo existe solo
// para agrupar en Préstamos/Pagos, con dependientes adultos que quieren seguir recibiendo
// sus propios avisos) -- por eso es un modo explícito, con default 'own' que no cambia el
// comportamiento de ningún grupo existente hasta que un admin lo configure.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE group_members
            ADD COLUMN IF NOT EXISTS notification_mode TEXT NOT NULL DEFAULT 'own'
            CHECK (notification_mode IN ('own', 'head_only', 'both'));
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE group_members DROP COLUMN IF EXISTS notification_mode;
    `);
}
