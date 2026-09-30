import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    LOCK TABLE savings_groups, charges, loans, annual_closeouts IN SHARE ROW EXCLUSIVE MODE;
    DROP TRIGGER annual_policy_activity ON charges;
    DROP TRIGGER annual_policy_activity ON loans;
    DROP TRIGGER annual_policy_activity ON annual_closeouts;

    CREATE OR REPLACE FUNCTION guard_annual_policy() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'UPDATE'
         AND EXISTS (SELECT 1 FROM annual_closeouts a WHERE a.group_id = OLD.id AND a.year = OLD.cycle_year AND a.status = 'frozen')
         AND (NEW.annual_rules IS DISTINCT FROM OLD.annual_rules OR NOT NEW.annual_rules_locked) THEN
        RAISE EXCEPTION 'El cierre ya fue aprobado; sus reglas se conservan';
      END IF;
      IF jsonb_typeof(NEW.annual_rules) IS DISTINCT FROM 'object'
         OR (SELECT count(*) FROM jsonb_object_keys(NEW.annual_rules)) <> 3 THEN
        RAISE EXCEPTION 'Reglas anuales inválidas';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_each(NEW.annual_rules) e WHERE e.key NOT IN ('thresholdPercent','bonusPercent','suspensionRetentionPercent') OR jsonb_typeof(e.value) <> 'number') THEN
        RAISE EXCEPTION 'Reglas anuales inválidas';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_each_text(NEW.annual_rules) e WHERE e.value::numeric < 0 OR e.value::numeric > 100) THEN
        RAISE EXCEPTION 'Los porcentajes deben estar entre 0 y 100';
      END IF;
      RETURN NEW;
    END $$;

    UPDATE savings_groups g SET annual_rules_locked = EXISTS (
      SELECT 1 FROM annual_closeouts a WHERE a.group_id = g.id AND a.year = g.cycle_year AND a.status = 'frozen'
    );

    CREATE OR REPLACE FUNCTION lock_annual_policy_on_activity() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.status = 'frozen' THEN
        UPDATE savings_groups SET annual_rules_locked = true
        WHERE id = NEW.group_id AND cycle_year = NEW.year AND NOT annual_rules_locked;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER annual_policy_activity BEFORE INSERT OR UPDATE ON annual_closeouts
      FOR EACH ROW EXECUTE FUNCTION lock_annual_policy_on_activity();
  `);
}

export async function down(): Promise<void> {
  throw new Error(
    'Las reglas e importes de cierres aprobados deben conservarse',
  );
}
