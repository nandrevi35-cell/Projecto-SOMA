import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Ahorro voluntario de diciembre (docs/ahorro-voluntario-diciembre.md). En los grupos «Sin cuota en
 * diciembre» un socio igual puede mandar su ahorro de diciembre: se registra como un cargo `fee`
 * de diciembre con `voluntary = true`, creado y pagado en la misma transacción. Suma a su ahorro y se
 * devuelve en el cierre, nunca genera multa (se paga al crearse y vence el 31 de diciembre) y NO
 * pesa en el reparto del interés (`getInterestDistribution` lo deja fuera de los aportes).
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`ALTER TABLE charges ADD COLUMN IF NOT EXISTS voluntary boolean NOT NULL DEFAULT false`);
    pgm.sql(`COMMENT ON COLUMN charges.voluntary IS 'Ahorro voluntario de un mes sin cuota (diciembre): suma al ahorro y al cierre, sin multa y fuera del reparto de interés'`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`ALTER TABLE charges DROP COLUMN IF EXISTS voluntary`);
}
