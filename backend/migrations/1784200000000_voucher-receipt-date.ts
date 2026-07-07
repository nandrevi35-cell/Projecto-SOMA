import { MigrationBuilder } from 'node-pg-migrate';

// Fecha impresa en el comprobante (ya se extraía en receipt-parser.ts pero se
// descartaba) -- distinta de `date`, que guarda el momento en que el admin confirmó el
// pago, no la fecha del comprobante en sí. Nullable: los vouchers históricos quedan
// con NULL, sin ningún impacto.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS receipt_date DATE;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE vouchers DROP COLUMN IF EXISTS receipt_date;
    `);
}
