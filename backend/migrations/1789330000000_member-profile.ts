import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Perfil del socio (docs/perfil.md, decisión del usuario 2026-12-16):
 *
 * - `users.nickname`: el apodo. Si lo escribe, es el nombre con que SOMA lo saluda en toda la
 *   página, la app y los WhatsApp; vacío, se usa `first_name` como siempre. Las listas de la
 *   administración siguen con el nombre completo.
 * - `users.avatar`: el avatar elegido (id de la galería de SOMA); NULL = sus iniciales.
 * - `auth_phone_changes`: cambiar de WhatsApp con un código de 6 dígitos que llega al número
 *   NUEVO (HMAC, 10 min, 5 intentos). El número anterior sigue hasta que se verifica el nuevo.
 * - `profile_change_requests`: fecha de nacimiento y sexo se cambian con aprobación de la
 *   administración; nombres y cédula, con «Pedir corrección». Una pendiente por campo.
 */
export function up(pgm: MigrationBuilder): void {
    pgm.sql(`
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS nickname TEXT
                CHECK (nickname IS NULL OR char_length(btrim(nickname)) BETWEEN 1 AND 30),
            ADD COLUMN IF NOT EXISTS avatar TEXT
                CHECK (avatar IS NULL OR avatar ~ '^[a-z0-9-]{1,30}$');

        CREATE TABLE IF NOT EXISTS auth_phone_changes (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            new_phone text NOT NULL,
            code_hash text NOT NULL,
            attempts integer NOT NULL DEFAULT 0,
            expires_at timestamptz NOT NULL,
            consumed_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_auth_phone_changes_user ON auth_phone_changes(user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS profile_change_requests (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            field text NOT NULL CHECK (field IN ('fecha_nacimiento', 'sexo', 'nombres', 'cedula')),
            current_value jsonb,
            requested_value jsonb NOT NULL,
            note text,
            status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
            resolution_note text,
            resolved_by text,
            resolved_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_profile_change_requests_pending
            ON profile_change_requests(user_id, field) WHERE status = 'pending';
        CREATE INDEX IF NOT EXISTS idx_profile_change_requests_status ON profile_change_requests(status, created_at);
    `);
}

export function down(pgm: MigrationBuilder): void {
    pgm.sql(`
        DROP TABLE IF EXISTS profile_change_requests;
        DROP TABLE IF EXISTS auth_phone_changes;
        ALTER TABLE users DROP COLUMN IF EXISTS avatar, DROP COLUMN IF EXISTS nickname;
    `);
}
