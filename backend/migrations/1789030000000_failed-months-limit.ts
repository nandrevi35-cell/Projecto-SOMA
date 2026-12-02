import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Meses fallados (docs/meses-fallados.md): `savings_groups.failed_months_limit` es cuántos meses
 * fallados en el ciclo llevan a un socio a "para suspender". 0 = control apagado.
 *
 * - Grupos existentes: 2027 en adelante con 3; los anteriores (el ciclo 2026) apagados.
 * - Un INSERT que no lo indique lo toma del año (misma regla), igual que capital_books.
 * - Entre 0 y 12, y cada cambio queda en el historial de configuración del grupo.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE savings_groups ADD COLUMN failed_months_limit INTEGER;
        UPDATE savings_groups SET failed_months_limit = CASE WHEN cycle_year >= 2027 THEN 3 ELSE 0 END;
        ALTER TABLE savings_groups ALTER COLUMN failed_months_limit SET NOT NULL;
        ALTER TABLE savings_groups ADD CONSTRAINT savings_groups_failed_months_limit_range
            CHECK (failed_months_limit BETWEEN 0 AND 12);

        CREATE OR REPLACE FUNCTION default_failed_months_limit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.failed_months_limit IS NULL THEN
            NEW.failed_months_limit := CASE WHEN COALESCE(NEW.cycle_year, 0) >= 2027 THEN 3 ELSE 0 END;
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER trg_default_failed_months_limit
          BEFORE INSERT ON savings_groups
          FOR EACH ROW EXECUTE FUNCTION default_failed_months_limit();

        CREATE OR REPLACE FUNCTION audit_failed_months_limit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.failed_months_limit IS DISTINCT FROM OLD.failed_months_limit THEN
            INSERT INTO group_configuration_history(group_id, section, previous_config, applied_config, actor_id)
            VALUES (NEW.id, 'failed_months_limit',
                    jsonb_build_object('failedMonthsLimit', OLD.failed_months_limit),
                    jsonb_build_object('failedMonthsLimit', NEW.failed_months_limit),
                    NULLIF(current_setting('soma.actor_id', true), '')::uuid);
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER failed_months_limit_history
          AFTER UPDATE OF failed_months_limit ON savings_groups
          FOR EACH ROW EXECUTE FUNCTION audit_failed_months_limit();
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TRIGGER IF EXISTS failed_months_limit_history ON savings_groups;
        DROP FUNCTION IF EXISTS audit_failed_months_limit();
        DROP TRIGGER IF EXISTS trg_default_failed_months_limit ON savings_groups;
        DROP FUNCTION IF EXISTS default_failed_months_limit();
        ALTER TABLE savings_groups DROP COLUMN failed_months_limit;
    `);
}
