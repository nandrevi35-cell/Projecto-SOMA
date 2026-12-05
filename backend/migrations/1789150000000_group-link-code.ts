import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Código único de cada grupo de ahorro (p. ej. SOMA-7K3Q) para vincularlo a su grupo de
 * WhatsApp: se envía el código dentro del chat desde el número de SOMA o del administrador
 * (docs/comprobantes-varios-grupos.md). Sin letras que se confunden (0/O, 1/I/L).
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE savings_groups ADD COLUMN IF NOT EXISTS link_code TEXT;

        CREATE OR REPLACE FUNCTION new_group_link_code() RETURNS TEXT LANGUAGE plpgsql AS $$
        DECLARE
            alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
            candidate TEXT;
        BEGIN
            LOOP
                candidate := 'SOMA-';
                FOR i IN 1..4 LOOP
                    candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
                END LOOP;
                EXIT WHEN NOT EXISTS (SELECT 1 FROM savings_groups WHERE link_code = candidate);
            END LOOP;
            RETURN candidate;
        END $$;

        UPDATE savings_groups SET link_code = new_group_link_code() WHERE link_code IS NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS savings_groups_link_code ON savings_groups (link_code);

        CREATE OR REPLACE FUNCTION fill_group_link_code() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.link_code IS NULL THEN NEW.link_code := new_group_link_code(); END IF;
            RETURN NEW;
        END $$;
        DROP TRIGGER IF EXISTS fill_group_link_code ON savings_groups;
        CREATE TRIGGER fill_group_link_code BEFORE INSERT ON savings_groups
            FOR EACH ROW EXECUTE FUNCTION fill_group_link_code();
        ALTER TABLE savings_groups ALTER COLUMN link_code SET NOT NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TRIGGER IF EXISTS fill_group_link_code ON savings_groups;
        DROP FUNCTION IF EXISTS fill_group_link_code();
        DROP INDEX IF EXISTS savings_groups_link_code;
        ALTER TABLE savings_groups DROP COLUMN IF EXISTS link_code;
        DROP FUNCTION IF EXISTS new_group_link_code();
    `);
}
