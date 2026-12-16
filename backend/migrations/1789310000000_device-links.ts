import type { MigrationBuilder } from 'node-pg-migrate';

/**
 * Vincular la app con la cuenta (docs/vincular-cuenta.md, decisión del usuario 2026-12-16).
 *
 * - auth_link_challenges: cada código de 6 dígitos enviado por WhatsApp para vincular un
 *   celular. El código se guarda como HMAC, nunca en texto plano.
 * - auth_device_links: cada celular vinculado a una cuenta. El celular guarda un secreto
 *   aleatorio; aquí solo su hash. Con él (y la huella, o el PIN que el backend compara aquí)
 *   se entra sin escribir la contraseña. `subject` es users.id o 'admin', igual que en
 *   auth_active_sessions, por eso no hay clave foránea.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS auth_link_challenges (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            subject text NOT NULL,
            device_id text NOT NULL,
            device_name text,
            code_hash text NOT NULL,
            attempts integer NOT NULL DEFAULT 0,
            expires_at timestamptz NOT NULL,
            consumed_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS auth_link_challenges_subject_idx ON auth_link_challenges (subject, created_at DESC);
        CREATE INDEX IF NOT EXISTS auth_link_challenges_created_idx ON auth_link_challenges (created_at);

        CREATE TABLE IF NOT EXISTS auth_device_links (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            subject text NOT NULL,
            device_id text NOT NULL,
            device_name text,
            secret_hash text NOT NULL,
            unlock_method text NOT NULL DEFAULT 'password',
            pin_hash text,
            pin_failures integer NOT NULL DEFAULT 0,
            created_at timestamptz NOT NULL DEFAULT NOW(),
            last_used_at timestamptz,
            revoked_at timestamptz,
            revoked_reason text,
            CONSTRAINT auth_device_links_method_check CHECK (unlock_method IN ('password', 'biometric', 'pin')),
            CONSTRAINT auth_device_links_pin_check CHECK ((unlock_method = 'pin') = (pin_hash IS NOT NULL))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS auth_device_links_active_idx
            ON auth_device_links (subject, device_id) WHERE revoked_at IS NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS auth_device_links;
        DROP TABLE IF EXISTS auth_link_challenges;
    `);
}
