import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Se quitó el código por WhatsApp del ingreso del administrador (decisión del usuario,
 * 2026-12-06): la tabla de desafíos que creó 1789200000000 ya no la usa nada. El tope por
 * comprobante (`auto_payment_config.max_amount`) de esa misma migración se conserva.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('DROP TABLE IF EXISTS auth_login_challenges;');
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS auth_login_challenges (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            subject TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS auth_login_challenges_subject_idx ON auth_login_challenges (subject);
    `);
}
