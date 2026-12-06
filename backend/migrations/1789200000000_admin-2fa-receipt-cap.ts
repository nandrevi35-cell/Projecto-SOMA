import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Seguimiento de la auditoría de seguridad (dic. 2026):
 *
 * - `auth_login_challenges`: segundo factor del administrador. Tras la contraseña correcta se
 *   envía un código de 6 dígitos por WhatsApp a ADMIN_WHATSAPP_PHONE; aquí se guarda solo su
 *   HMAC, cuándo vence (5 min) y los intentos fallidos (5 como máximo).
 * - `auto_payment_config.max_amount`: monto máximo que un comprobante de WhatsApp puede
 *   registrar solo, por grupo. Uno más alto queda para revisión del administrador (una
 *   captura editada ya no puede marcar como pagado un monto grande). NULL = sin tope.
 *
 * El código tolera que esta migración aún no esté aplicada: sin la tabla el admin entra solo
 * con contraseña (como antes) y sin la columna no hay tope.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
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

        ALTER TABLE auto_payment_config
            ADD COLUMN IF NOT EXISTS max_amount NUMERIC(12, 2)
            CHECK (max_amount IS NULL OR max_amount > 0);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE auto_payment_config DROP COLUMN IF EXISTS max_amount;
        DROP TABLE IF EXISTS auth_login_challenges;
    `);
}
