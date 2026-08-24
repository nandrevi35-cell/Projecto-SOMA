import { MigrationBuilder } from 'node-pg-migrate';

// Cuando el sistema congela la multa acumulada de un cargo al pagarse su base (ver
// freezeFineCharge en charges.service.ts), crea un nuevo cargo de type='fine'. Esta
// columna enlaza ese cargo-multa con el cargo original que lo generó -- permite:
//   1. Trazabilidad: saber de qué cuota/préstamo vencido proviene la multa.
//   2. Reversión automática: al revertir el pago original, se puede eliminar el fine
//      asociado en la misma transacción (ver revertVoucherByChargeId).
// Nullable: los cargos creados por otros medios (bulk, préstamos, etc.) no tienen fuente.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE charges
            ADD COLUMN IF NOT EXISTS source_charge_id UUID REFERENCES charges(id) ON DELETE SET NULL;

        CREATE INDEX IF NOT EXISTS idx_charges_source_charge
            ON charges(source_charge_id) WHERE source_charge_id IS NOT NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_charges_source_charge;
        ALTER TABLE charges DROP COLUMN IF EXISTS source_charge_id;
    `);
}
