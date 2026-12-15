import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Quién verificó el WhatsApp de cada cuenta y cuándo (docs/verificacion-de-whatsapp.md).
 *
 * `whatsapp_verified_by`: 'whatsapp' (el socio escribió desde su número y n8n lo pasó),
 * 'respaldo' (n8n no lo procesó y el backend lo encontró en Evolution) o 'admin:<sub>'
 * (el administrador lo marcó a mano después de revisar el chat en el celular de SOMA).
 * Columnas nuevas y nulas: el código anterior sigue funcionando, se puede aplicar antes del deploy.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS whatsapp_verified_at TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS whatsapp_verified_by TEXT;
        COMMENT ON COLUMN users.whatsapp_verified_by IS
            'whatsapp | respaldo | admin:<sub>: por qué camino se verificó el número';
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`ALTER TABLE users DROP COLUMN IF EXISTS whatsapp_verified_by, DROP COLUMN IF EXISTS whatsapp_verified_at;`);
}
