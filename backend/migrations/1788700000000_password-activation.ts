import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Activación de cuenta por WhatsApp.
 *
 * `users.password_set_at` marca cuándo el socio fijó él mismo su contraseña. NULL significa
 * "cuenta pendiente de activar": el login no acepta contraseña y lleva al socio a "Activar mi
 * cuenta", donde recibe un código por WhatsApp al número registrado y crea su contraseña.
 *
 * Esta migración NO cambia el acceso de nadie: rellena la fecha en todas las cuentas
 * existentes. Exigir la activación a todos los socios es un paso aparte y explícito
 * (docs/activacion-de-cuentas.md). La administración no es una fila de `users`.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS password_set_at TIMESTAMPTZ;
        UPDATE users SET password_set_at = COALESCE(updated_at, created_at, NOW()) WHERE password_set_at IS NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`ALTER TABLE users DROP COLUMN IF EXISTS password_set_at;`);
}
