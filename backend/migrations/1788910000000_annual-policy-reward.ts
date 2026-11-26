import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Premios por buen desempeño (docs/ahorro-extra.md §2.9): las normas anuales del grupo
 * (`savings_groups.annual_rules`) admiten una cuarta clave opcional, `rewardPercent` (% del
 * interés del año que se separa como fondo de premios; 0 o ausente = sin premios). Solo la usan
 * los grupos 2027+ (GroupsService la descarta en grupos anteriores).
 *
 * Reemplaza guard_annual_policy conservando todo lo que ya hacía (1787800000000): no se editan
 * las normas de un cierre congelado y cada valor es un número entre 0 y 100; ahora las tres claves
 * de siempre son obligatorias y `rewardPercent` es opcional. El historial de cambios
 * (audit_annual_policy) no cambia: modificar el porcentaje queda registrado como antes.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE OR REPLACE FUNCTION guard_annual_policy() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'UPDATE'
             AND EXISTS (SELECT 1 FROM annual_closeouts a WHERE a.group_id = OLD.id AND a.year = OLD.cycle_year AND a.status = 'frozen')
             AND (NEW.annual_rules IS DISTINCT FROM OLD.annual_rules OR NOT NEW.annual_rules_locked) THEN
            RAISE EXCEPTION 'El cierre ya fue aprobado; sus reglas se conservan';
          END IF;
          IF jsonb_typeof(NEW.annual_rules) IS DISTINCT FROM 'object'
             OR NOT (NEW.annual_rules ?& ARRAY['thresholdPercent','bonusPercent','suspensionRetentionPercent']) THEN
            RAISE EXCEPTION 'Reglas anuales inválidas';
          END IF;
          IF EXISTS (SELECT 1 FROM jsonb_each(NEW.annual_rules) e
                     WHERE e.key NOT IN ('thresholdPercent','bonusPercent','suspensionRetentionPercent','rewardPercent')
                        OR jsonb_typeof(e.value) <> 'number') THEN
            RAISE EXCEPTION 'Reglas anuales inválidas';
          END IF;
          IF EXISTS (SELECT 1 FROM jsonb_each_text(NEW.annual_rules) e WHERE e.value::numeric < 0 OR e.value::numeric > 100) THEN
            RAISE EXCEPTION 'Los porcentajes deben estar entre 0 y 100';
          END IF;
          RETURN NEW;
        END $$;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    // Vuelve a exigir exactamente las tres claves; falla si algún grupo ya guardó rewardPercent.
    pgm.sql(`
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
    `);
}
