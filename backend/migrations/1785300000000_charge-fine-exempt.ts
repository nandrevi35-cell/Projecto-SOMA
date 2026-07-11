import { MigrationBuilder } from 'node-pg-migrate';

// settleMemberSavings/settleFamilySavings reabren cuotas fee/agasajo ya PAGADAS a
// pending/partial cuando reclaman su ahorro para cubrir otra deuda (comportamiento
// intencional, ver CLAUDE.md). El problema: esa cuota queda con un due_date que
// puede ser de meses atrás, y el cálculo de multa en vivo (checkOverdue) no
// distingue "el socio nunca pagó" de "esto se pagó a tiempo, un admin reasignó el
// dinero después" -- generaba multas gigantes sobre dinero que en realidad sí se
// pagó puntualmente. Esta bandera marca esas cuotas para que checkOverdue
// (fine-utils.ts / financialUtils.ts) nunca les calcule multa, sin importar cuánto
// tiempo quede pendiente.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE charges ADD COLUMN fine_exempt BOOLEAN NOT NULL DEFAULT false;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE charges DROP COLUMN IF EXISTS fine_exempt;
    `);
}
