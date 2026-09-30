import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    LOCK TABLE savings_groups IN SHARE MODE;
    ALTER TABLE charges ADD COLUMN rules_config jsonb;
    -- Preserve the pre-migration calculation as a baseline; historical rules that
    -- were never stored cannot be reconstructed. No monetary field is updated.
    UPDATE charges c SET rules_config = COALESCE(g.modules_config, '{}'::jsonb)
      FROM savings_groups g WHERE g.id = c.group_id;
    ALTER TABLE loans ADD COLUMN rules_config jsonb;
    UPDATE loans l SET rules_config = COALESCE(
      (SELECT c.rules_config FROM charges c WHERE c.loan_id = l.id ORDER BY c.created_at, c.id LIMIT 1), g.modules_config, '{}'::jsonb)
      FROM savings_groups g WHERE g.id = l.group_id;
    UPDATE charges SET rules_config = '{}'::jsonb WHERE rules_config IS NULL;
    UPDATE loans SET rules_config = '{}'::jsonb WHERE rules_config IS NULL;
    ALTER TABLE charges ALTER COLUMN rules_config SET NOT NULL;
    ALTER TABLE loans ALTER COLUMN rules_config SET NOT NULL;
    CREATE FUNCTION preserve_charge_rules() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'UPDATE' THEN
        IF NEW.rules_config IS DISTINCT FROM OLD.rules_config THEN
          RAISE EXCEPTION 'Las reglas de un cargo registrado no se pueden modificar';
        END IF;
      ELSIF NEW.rules_config IS NULL THEN
        IF TG_TABLE_NAME = 'charges' THEN
          IF NEW.loan_id IS NOT NULL THEN
            SELECT rules_config INTO NEW.rules_config FROM loans WHERE id = NEW.loan_id FOR SHARE;
          END IF;
        END IF;
        IF NEW.rules_config IS NULL THEN
          SELECT applied_config INTO NEW.rules_config FROM group_configuration_history
            WHERE group_id = NEW.group_id AND section = 'baseline' AND NEW.created_at < changed_at
            ORDER BY id LIMIT 1;
        END IF;
        IF NEW.rules_config IS NULL THEN
        SELECT COALESCE(modules_config, '{}'::jsonb) INTO NEW.rules_config
          FROM savings_groups WHERE id = NEW.group_id FOR SHARE;
        END IF;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER charge_rules_guard BEFORE INSERT OR UPDATE ON charges
      FOR EACH ROW EXECUTE FUNCTION preserve_charge_rules();

    CREATE TRIGGER loan_rules_guard BEFORE INSERT OR UPDATE ON loans
      FOR EACH ROW EXECUTE FUNCTION preserve_charge_rules();

    CREATE TABLE group_configuration_history (
      id bigserial PRIMARY KEY,
      group_id uuid NOT NULL REFERENCES savings_groups(id),
      section text NOT NULL,
      previous_config jsonb NOT NULL,
      applied_config jsonb NOT NULL,
      actor_id uuid,
      changed_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO group_configuration_history(group_id, section, previous_config, applied_config)
      SELECT id, 'baseline', '{}'::jsonb, COALESCE(modules_config, '{}'::jsonb) FROM savings_groups;
    CREATE FUNCTION prevent_configuration_history_changes() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'El historial de configuración no se puede modificar ni eliminar';
    END $$;
    CREATE TRIGGER configuration_history_guard BEFORE UPDATE OR DELETE ON group_configuration_history
      FOR EACH ROW EXECUTE FUNCTION prevent_configuration_history_changes();
    CREATE INDEX group_configuration_history_lookup ON group_configuration_history(group_id, changed_at DESC);
    CREATE FUNCTION audit_group_configuration() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE previous jsonb; applied jsonb; owner uuid;
    BEGIN
      IF TG_TABLE_NAME = 'savings_groups' THEN
        owner := NEW.id;
        previous := COALESCE(OLD.modules_config, '{}'::jsonb);
        applied := COALESCE(NEW.modules_config, '{}'::jsonb);
      ELSE
        owner := NEW.group_id;
        previous := CASE WHEN TG_OP = 'INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) - 'updated_at' - 'created_at' END;
        applied := to_jsonb(NEW) - 'updated_at' - 'created_at';
      END IF;
      IF previous IS DISTINCT FROM applied THEN
        INSERT INTO group_configuration_history(group_id, section, previous_config, applied_config, actor_id)
          VALUES (owner, TG_TABLE_NAME, previous, applied,
            NULLIF(current_setting('soma.actor_id', true), '')::uuid);
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER audit_modules_configuration AFTER UPDATE OF modules_config ON savings_groups
      FOR EACH ROW EXECUTE FUNCTION audit_group_configuration();
    CREATE TRIGGER audit_receipt_configuration AFTER INSERT OR UPDATE ON auto_payment_config
      FOR EACH ROW EXECUTE FUNCTION audit_group_configuration();
    CREATE TRIGGER audit_notification_configuration AFTER INSERT OR UPDATE ON notification_automation_config
      FOR EACH ROW EXECUTE FUNCTION audit_group_configuration();
  `);
}

export async function down(): Promise<void> {
  throw new Error(
    'Esta migración conserva reglas e historial; no admite reversión destructiva.',
  );
}
