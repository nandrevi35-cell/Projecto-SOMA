import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Eliminar la cuenta (docs/eliminar-cuenta.md, decisión del usuario 2026-12-19, exigido por
 * Google Play):
 *
 * - `account_deletion_requests`: el socio la pide desde su perfil (web o app); la atiende la
 *   administración en Usuarios. Una pendiente por socio. Guarda solo una pista del socio
 *   (`display_name`, `cedula_hint`) para la bandeja; si la cuenta se borra entera, la pista se
 *   reemplaza por «Cuenta eliminada» y `user_id` queda NULL.
 * - `users.closed_at`: cuenta CERRADA. Con historial de dinero no se borra la fila (los pagos,
 *   préstamos y cierres del grupo la necesitan): se quitan sus datos personales y no vuelve a
 *   entrar.
 */
export function up(pgm: MigrationBuilder): void {
    pgm.sql(`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS closed_at timestamptz;

        CREATE TABLE IF NOT EXISTS account_deletion_requests (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid REFERENCES users(id) ON DELETE SET NULL,
            display_name text NOT NULL,
            cedula_hint text,
            reason text CHECK (reason IS NULL OR char_length(reason) <= 300),
            status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cancelled', 'completed', 'rejected')),
            outcome text CHECK (outcome IS NULL OR outcome IN ('deleted', 'closed')),
            resolution_note text,
            resolved_by text,
            resolved_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT NOW(),
            CHECK ((status = 'completed') = (outcome IS NOT NULL))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_account_deletion_pending
            ON account_deletion_requests(user_id) WHERE status = 'pending';
        CREATE INDEX IF NOT EXISTS idx_account_deletion_status ON account_deletion_requests(status, created_at);
    `);
}

export function down(pgm: MigrationBuilder): void {
    pgm.sql(`
        DROP TABLE IF EXISTS account_deletion_requests;
        ALTER TABLE users DROP COLUMN IF EXISTS closed_at;
    `);
}
