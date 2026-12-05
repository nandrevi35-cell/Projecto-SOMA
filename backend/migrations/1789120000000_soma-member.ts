import { MigrationBuilder } from 'node-pg-migrate';

/**
 * SOMA como socio ahorrador de un grupo (docs/soma-socio.md).
 *
 * - Una sola cuenta `users.is_soma`: no inicia sesión, no tiene teléfono propio.
 * - En cada grupo donde participa, su `group_members.family_head_id` es la persona
 *   RESPONSABLE (cualquier persona registrada, sea o no socia de ese grupo) y su
 *   `notification_mode` es siempre 'head_only': los avisos de SOMA le llegan a ella y sus
 *   comprobantes se reconocen como pagos de SOMA.
 * - `soma_contact_phone(grupo, socio)` da el teléfono al que se le escribe a un socio: el
 *   suyo, o el del responsable si es SOMA.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS is_soma BOOLEAN NOT NULL DEFAULT false;
        CREATE UNIQUE INDEX IF NOT EXISTS users_single_soma ON users (is_soma) WHERE is_soma;

        -- Contraseña '!' no es un hash bcrypt: ninguna contraseña coincide. El login además
        -- rechaza is_soma explícitamente.
        INSERT INTO users (first_name, second_name, cedula, email, password, is_active, whatsapp_verified, password_set_at, is_soma)
        SELECT 'SOMA', '', 'SOMA', 'soma@bancasoma.online', '!', true, true, NOW(), true
        WHERE NOT EXISTS (SELECT 1 FROM users WHERE is_soma);

        CREATE OR REPLACE FUNCTION soma_contact_phone(p_group UUID, p_user UUID) RETURNS TEXT
        LANGUAGE sql STABLE AS $$
            SELECT CASE WHEN u.is_soma THEN head.telefono ELSE u.telefono END
            FROM users u
            LEFT JOIN group_members gm ON gm.group_id = p_group AND gm.user_id = u.id
            LEFT JOIN users head ON head.id = gm.family_head_id
            WHERE u.id = p_user
        $$;

        -- SOMA siempre tiene responsable y sus avisos van solo a él; SOMA no es responsable
        -- de nadie.
        CREATE OR REPLACE FUNCTION guard_soma_membership() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_soma) THEN
                IF NEW.family_head_id IS NULL THEN
                    RAISE EXCEPTION 'SOMA necesita una persona responsable en el grupo';
                END IF;
                IF NEW.notification_mode IS DISTINCT FROM 'head_only' THEN
                    RAISE EXCEPTION 'Los avisos de SOMA van solo a su responsable';
                END IF;
            END IF;
            IF NEW.family_head_id IS NOT NULL AND EXISTS (SELECT 1 FROM users WHERE id = NEW.family_head_id AND is_soma) THEN
                RAISE EXCEPTION 'SOMA no puede ser responsable de otro socio';
            END IF;
            RETURN NEW;
        END $$;
        DROP TRIGGER IF EXISTS guard_soma_membership ON group_members;
        CREATE TRIGGER guard_soma_membership BEFORE INSERT OR UPDATE ON group_members
            FOR EACH ROW EXECUTE FUNCTION guard_soma_membership();
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TRIGGER IF EXISTS guard_soma_membership ON group_members;
        DROP FUNCTION IF EXISTS guard_soma_membership();
        DROP FUNCTION IF EXISTS soma_contact_phone(UUID, UUID);
        DELETE FROM users WHERE is_soma AND NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.user_id = users.id);
        DROP INDEX IF EXISTS users_single_soma;
        ALTER TABLE users DROP COLUMN IF EXISTS is_soma;
    `);
}
