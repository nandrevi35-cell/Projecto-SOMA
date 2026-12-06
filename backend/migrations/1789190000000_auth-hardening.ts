import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Endurecimiento del acceso (auditoría de seguridad, dic. 2026):
 *
 * - Códigos de activación/recuperación por WhatsApp: cuándo se pidió el último, cuántos se
 *   enviaron hoy (día de Ecuador) y cuántos intentos fallidos lleva el código vigente. Antes
 *   cualquiera podía pedir códigos sin límite por cédula: agotaba el tope diario de 100
 *   WhatsApp de SOMA y dejaba al socio atacado sin poder activar su cuenta. El contador de
 *   intentos vivía en memoria y se reiniciaba en cada despliegue.
 * - `auth_login_failures`: intentos fallidos de ingreso por cuenta (`admin` o el id del
 *   usuario). A los 5 seguidos el ingreso de esa cuenta se pausa 15 minutos, además del
 *   límite por IP que ya existía.
 *
 * El código tolera que esta migración aún no esté aplicada (se aplica a mano tras desplegar):
 * sin las columnas o la tabla, se comporta como antes.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS recovery_requested_at TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS recovery_sends_day DATE,
            ADD COLUMN IF NOT EXISTS recovery_sends_count INTEGER NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS recovery_failures INTEGER NOT NULL DEFAULT 0;

        CREATE INDEX IF NOT EXISTS users_recovery_sends_day_idx
            ON users (recovery_sends_day) WHERE recovery_sends_day IS NOT NULL;

        CREATE TABLE IF NOT EXISTS auth_login_failures (
            subject TEXT PRIMARY KEY,
            failures INTEGER NOT NULL DEFAULT 0,
            locked_until TIMESTAMPTZ,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS auth_login_failures;
        DROP INDEX IF EXISTS users_recovery_sends_day_idx;
        ALTER TABLE users
            DROP COLUMN IF EXISTS recovery_requested_at,
            DROP COLUMN IF EXISTS recovery_sends_day,
            DROP COLUMN IF EXISTS recovery_sends_count,
            DROP COLUMN IF EXISTS recovery_failures;
    `);
}
