import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Bolsas de capital por grupo (docs/ahorro-extra.md §9): hasta ahora se decidía por el año
 * (`cycle_year >= 2027`); ahora es una opción del grupo, `savings_groups.capital_books`.
 *
 * - Los grupos existentes conservan lo que tenían: 2027 en adelante con bolsas, antes sin ellas.
 * - Un INSERT que no la indique la toma del año (misma regla de antes), así los scripts y pruebas
 *   que crean grupos a mano siguen igual. La app crea los grupos nuevos con las bolsas activadas.
 * - Candado: solo se puede cambiar mientras el grupo no tenga préstamos, actividades ni
 *   depósitos de ahorro extra. Cambiarla después rompería el registro de quién financió qué
 *   (capital_fundings) y la verificación nocturna. El servicio da el mismo mensaje antes de llegar aquí.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE savings_groups ADD COLUMN capital_books BOOLEAN NOT NULL DEFAULT false;
        UPDATE savings_groups SET capital_books = true WHERE cycle_year >= 2027;
        ALTER TABLE savings_groups ALTER COLUMN capital_books DROP DEFAULT;

        CREATE OR REPLACE FUNCTION guard_capital_books() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'INSERT' THEN
            IF NEW.capital_books IS NULL THEN
              NEW.capital_books := COALESCE(NEW.cycle_year, 0) >= 2027;
            END IF;
            RETURN NEW;
          END IF;
          IF NEW.capital_books IS DISTINCT FROM OLD.capital_books THEN
            IF NEW.capital_books IS NULL THEN
              RAISE EXCEPTION 'Las bolsas de capital deben estar activadas o desactivadas';
            END IF;
            IF EXISTS (SELECT 1 FROM loans WHERE group_id = OLD.id)
               OR EXISTS (SELECT 1 FROM extra_activities WHERE group_id = OLD.id)
               OR EXISTS (SELECT 1 FROM charges WHERE group_id = OLD.id AND type = 'extra_savings') THEN
              RAISE EXCEPTION 'Las bolsas de capital quedan fijas desde el primer préstamo, actividad o depósito de ahorro extra';
            END IF;
          END IF;
          RETURN NEW;
        END $$;

        CREATE TRIGGER trg_guard_capital_books
          BEFORE INSERT OR UPDATE OF capital_books ON savings_groups
          FOR EACH ROW EXECUTE FUNCTION guard_capital_books();
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TRIGGER IF EXISTS trg_guard_capital_books ON savings_groups;
        DROP FUNCTION IF EXISTS guard_capital_books();
        ALTER TABLE savings_groups DROP COLUMN capital_books;
    `);
}
