import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Los gastos planificados (`personal_plans`, kind = 'expense') también avisan por WhatsApp, igual
 * que los pagos por realizar: el día 1 del mes y el día planificado. Cada aviso se reclama en
 * `personal_reminder_deliveries` (único por día), así que solo hace falta admitir el nuevo origen.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
      ALTER TABLE personal_reminder_deliveries DROP CONSTRAINT IF EXISTS personal_reminder_deliveries_source_type_check;
      ALTER TABLE personal_reminder_deliveries ADD CONSTRAINT personal_reminder_deliveries_source_type_check
        CHECK (source_type IN ('obligation', 'loan', 'plan'));
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
      DELETE FROM personal_reminder_deliveries WHERE source_type = 'plan';
      ALTER TABLE personal_reminder_deliveries DROP CONSTRAINT IF EXISTS personal_reminder_deliveries_source_type_check;
      ALTER TABLE personal_reminder_deliveries ADD CONSTRAINT personal_reminder_deliveries_source_type_check
        CHECK (source_type IN ('obligation', 'loan'));
    `);
}
