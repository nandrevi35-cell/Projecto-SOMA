import { MigrationBuilder } from 'node-pg-migrate';

// Condonación de interés de préstamo (panel de Suspensión): el interés de un
// loan_payment no vive en una columna propia -- va sumado dentro de `amount`
// (capital/mes + interés/mes, ver LoansService.createLoan). Esta bandera marca
// las cuotas a las que se les reescribió `amount` a solo-capital para condonar
// el interés, y es la señal que getGlobalCollections/getMonthlyMetrics/
// getInterestDistribution (charges.service.ts) usan para dejar de contar ese
// interés como pendiente o generado, sin perder el capital exigible.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE charges ADD COLUMN interest_waived BOOLEAN NOT NULL DEFAULT false;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE charges DROP COLUMN IF EXISTS interest_waived;
    `);
}
