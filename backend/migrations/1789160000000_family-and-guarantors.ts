import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Familias y avales (docs/familias-y-avales.md).
 *
 * - family_relationships: parentescos entre personas, fuera de los grupos. Una fila por par;
 *   a_role es lo que user_a es de user_b («madre») y b_role lo inverso («hijo»).
 * - group_members.guarantor_id: el aval de un socio dentro de un grupo. El aval responde con
 *   su ahorro por lo que el avalado deje sin pagar (lo aprueba el admin en Suspensión).
 *   Debe ser socio del mismo grupo; quién puede avalar (adulto, con un ciclo anterior) lo
 *   valida el servicio.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS family_relationships (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_a UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            user_b UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            kind TEXT NOT NULL CHECK (kind IN ('parent', 'partner', 'sibling', 'grandparent', 'uncle', 'cousin', 'in_law', 'sibling_in_law', 'other')),
            a_role TEXT NOT NULL,
            b_role TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_by TEXT,
            CHECK (user_a <> user_b)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS family_relationships_pair
            ON family_relationships (LEAST(user_a, user_b), GREATEST(user_a, user_b));
        CREATE INDEX IF NOT EXISTS family_relationships_b ON family_relationships (user_b);

        CREATE OR REPLACE FUNCTION guard_family_relationship() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF EXISTS (SELECT 1 FROM users WHERE id IN (NEW.user_a, NEW.user_b) AND is_soma) THEN
                RAISE EXCEPTION 'SOMA no tiene parientes';
            END IF;
            RETURN NEW;
        END $$;
        DROP TRIGGER IF EXISTS guard_family_relationship ON family_relationships;
        CREATE TRIGGER guard_family_relationship BEFORE INSERT OR UPDATE ON family_relationships
            FOR EACH ROW EXECUTE FUNCTION guard_family_relationship();

        ALTER TABLE group_members
            ADD COLUMN IF NOT EXISTS guarantor_id UUID REFERENCES users(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS guarantor_set_at TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS guarantor_set_by TEXT;
        CREATE INDEX IF NOT EXISTS group_members_guarantor ON group_members (group_id, guarantor_id) WHERE guarantor_id IS NOT NULL;

        CREATE OR REPLACE FUNCTION guard_guarantor() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.guarantor_id IS NULL THEN RETURN NEW; END IF;
            IF NEW.guarantor_id = NEW.user_id THEN
                RAISE EXCEPTION 'Un socio no puede ser su propio aval';
            END IF;
            IF EXISTS (SELECT 1 FROM users WHERE id IN (NEW.user_id, NEW.guarantor_id) AND is_soma) THEN
                RAISE EXCEPTION 'SOMA no avala ni es avalado';
            END IF;
            IF NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = NEW.group_id AND user_id = NEW.guarantor_id) THEN
                RAISE EXCEPTION 'El aval debe ser socio del mismo grupo';
            END IF;
            RETURN NEW;
        END $$;
        DROP TRIGGER IF EXISTS guard_guarantor ON group_members;
        CREATE TRIGGER guard_guarantor BEFORE INSERT OR UPDATE OF guarantor_id ON group_members
            FOR EACH ROW EXECUTE FUNCTION guard_guarantor();

        -- Si el aval sale del grupo, sus avalados quedan sin aval (no apuntando afuera).
        CREATE OR REPLACE FUNCTION release_guarantees() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            UPDATE group_members SET guarantor_id = NULL, guarantor_set_at = NULL, guarantor_set_by = NULL
             WHERE group_id = OLD.group_id AND guarantor_id = OLD.user_id;
            RETURN OLD;
        END $$;
        DROP TRIGGER IF EXISTS release_guarantees ON group_members;
        CREATE TRIGGER release_guarantees AFTER DELETE ON group_members
            FOR EACH ROW EXECUTE FUNCTION release_guarantees();
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TRIGGER IF EXISTS release_guarantees ON group_members;
        DROP FUNCTION IF EXISTS release_guarantees();
        DROP TRIGGER IF EXISTS guard_guarantor ON group_members;
        DROP FUNCTION IF EXISTS guard_guarantor();
        DROP INDEX IF EXISTS group_members_guarantor;
        ALTER TABLE group_members
            DROP COLUMN IF EXISTS guarantor_set_by,
            DROP COLUMN IF EXISTS guarantor_set_at,
            DROP COLUMN IF EXISTS guarantor_id;
        DROP TRIGGER IF EXISTS guard_family_relationship ON family_relationships;
        DROP FUNCTION IF EXISTS guard_family_relationship();
        DROP TABLE IF EXISTS family_relationships;
    `);
}
