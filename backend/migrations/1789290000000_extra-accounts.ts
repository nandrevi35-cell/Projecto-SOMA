import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Cuenta adicional de un socio (docs/cuenta-adicional.md, decisión del usuario 2026-12-15):
 * una persona que quiere ahorrar con una cuenta más en el grupo, sin un segundo registro.
 *
 * - `users.account_owner_id`: la cuenta adicional es una fila de `users` sin teléfono ni
 *   inicio de sesión (cédula interna que no es de 10 dígitos, contraseña que no es un hash),
 *   cuyo dueño es una persona registrada.
 * - En cada grupo, su `family_head_id` es SIEMPRE su dueño y sus avisos van solo a él
 *   (`head_only`), igual que SOMA con su responsable; una cuenta adicional no es responsable
 *   ni aval de nadie.
 * - `soma_contact_phone` da el teléfono del dueño para la cuenta adicional.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS account_owner_id UUID REFERENCES users(id) ON DELETE RESTRICT;
        CREATE INDEX IF NOT EXISTS users_account_owner_idx ON users (account_owner_id) WHERE account_owner_id IS NOT NULL;
        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_owner_valid;
        ALTER TABLE users ADD CONSTRAINT users_account_owner_valid
            CHECK (account_owner_id IS NULL OR (account_owner_id <> id AND NOT is_soma));

        CREATE OR REPLACE FUNCTION soma_contact_phone(p_group UUID, p_user UUID) RETURNS TEXT
        LANGUAGE sql STABLE AS $$
            SELECT CASE WHEN u.is_soma OR u.account_owner_id IS NOT NULL THEN head.telefono ELSE u.telefono END
            FROM users u
            LEFT JOIN group_members gm ON gm.group_id = p_group AND gm.user_id = u.id
            LEFT JOIN users head ON head.id = gm.family_head_id
            WHERE u.id = p_user
        $$;

        CREATE OR REPLACE FUNCTION guard_extra_account_membership() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE
            v_owner UUID;
        BEGIN
            SELECT account_owner_id INTO v_owner FROM users WHERE id = NEW.user_id;
            IF v_owner IS NOT NULL THEN
                IF NEW.family_head_id IS DISTINCT FROM v_owner THEN
                    RAISE EXCEPTION 'Los avisos de una cuenta adicional van siempre a su dueño';
                END IF;
                IF NEW.notification_mode IS DISTINCT FROM 'head_only' THEN
                    RAISE EXCEPTION 'Los avisos de una cuenta adicional van solo a su dueño';
                END IF;
                IF NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = NEW.group_id AND gm.user_id = v_owner) THEN
                    RAISE EXCEPTION 'El dueño de la cuenta adicional tiene que ser socio del grupo';
                END IF;
            END IF;
            IF NEW.family_head_id IS NOT NULL AND EXISTS (SELECT 1 FROM users WHERE id = NEW.family_head_id AND account_owner_id IS NOT NULL) THEN
                RAISE EXCEPTION 'Una cuenta adicional no puede ser responsable de otro socio';
            END IF;
            IF NEW.guarantor_id IS NOT NULL AND EXISTS (SELECT 1 FROM users WHERE id = NEW.guarantor_id AND account_owner_id IS NOT NULL) THEN
                RAISE EXCEPTION 'Una cuenta adicional no puede ser aval';
            END IF;
            RETURN NEW;
        END $$;
        DROP TRIGGER IF EXISTS guard_extra_account_membership ON group_members;
        CREATE TRIGGER guard_extra_account_membership BEFORE INSERT OR UPDATE ON group_members
            FOR EACH ROW EXECUTE FUNCTION guard_extra_account_membership();
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TRIGGER IF EXISTS guard_extra_account_membership ON group_members;
        DROP FUNCTION IF EXISTS guard_extra_account_membership();
        CREATE OR REPLACE FUNCTION soma_contact_phone(p_group UUID, p_user UUID) RETURNS TEXT
        LANGUAGE sql STABLE AS $$
            SELECT CASE WHEN u.is_soma THEN head.telefono ELSE u.telefono END
            FROM users u
            LEFT JOIN group_members gm ON gm.group_id = p_group AND gm.user_id = u.id
            LEFT JOIN users head ON head.id = gm.family_head_id
            WHERE u.id = p_user
        $$;
        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_owner_valid;
        DROP INDEX IF EXISTS users_account_owner_idx;
        ALTER TABLE users DROP COLUMN IF EXISTS account_owner_id;
    `);
}
