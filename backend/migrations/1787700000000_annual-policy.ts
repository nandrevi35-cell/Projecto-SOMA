import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    LOCK TABLE savings_groups IN SHARE ROW EXCLUSIVE MODE;
    ALTER TABLE savings_groups
      ADD COLUMN annual_rules jsonb NOT NULL DEFAULT '{"thresholdPercent":65,"bonusPercent":10,"suspensionRetentionPercent":50}',
      ADD COLUMN annual_rules_locked boolean NOT NULL DEFAULT false;
    UPDATE savings_groups g SET annual_rules_locked = true
    WHERE EXISTS (SELECT 1 FROM charges c WHERE c.group_id = g.id)
       OR EXISTS (SELECT 1 FROM loans l WHERE l.group_id = g.id)
       OR EXISTS (SELECT 1 FROM annual_closeouts a WHERE a.group_id = g.id);

    CREATE FUNCTION guard_annual_policy() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'UPDATE' AND OLD.annual_rules_locked AND (NEW.annual_rules IS DISTINCT FROM OLD.annual_rules OR NOT NEW.annual_rules_locked) THEN
        RAISE EXCEPTION 'Las reglas anuales de este ciclo ya están fijadas';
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
    CREATE TRIGGER annual_policy_guard BEFORE INSERT OR UPDATE ON savings_groups FOR EACH ROW EXECUTE FUNCTION guard_annual_policy();

    CREATE FUNCTION lock_annual_policy_on_activity() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE savings_groups SET annual_rules_locked = true WHERE id = NEW.group_id AND NOT annual_rules_locked;
      RETURN NEW;
    END $$;
    CREATE TRIGGER annual_policy_activity BEFORE INSERT ON charges FOR EACH ROW EXECUTE FUNCTION lock_annual_policy_on_activity();
    CREATE TRIGGER annual_policy_activity BEFORE INSERT ON loans FOR EACH ROW EXECUTE FUNCTION lock_annual_policy_on_activity();
    CREATE TRIGGER annual_policy_activity BEFORE INSERT ON annual_closeouts FOR EACH ROW EXECUTE FUNCTION lock_annual_policy_on_activity();

    CREATE FUNCTION audit_annual_policy() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.annual_rules IS DISTINCT FROM OLD.annual_rules THEN
        INSERT INTO group_configuration_history(group_id,section,previous_config,applied_config,actor_id)
        VALUES(NEW.id,'annual_policy',OLD.annual_rules,NEW.annual_rules,NULLIF(current_setting('soma.actor_id',true),'')::uuid);
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER annual_policy_history AFTER UPDATE ON savings_groups FOR EACH ROW EXECUTE FUNCTION audit_annual_policy();
  `);
}

export async function down(): Promise<void> {
  throw new Error('Las reglas históricas del ciclo no admiten eliminación');
}
