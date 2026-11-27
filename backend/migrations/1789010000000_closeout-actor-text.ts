import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Quién hizo cada acción del cierre anual: las columnas eran UUID con llave a `users`, pero el
 * administrador entra con ADMIN_USERNAME y su sesión lleva `sub = 'admin'` (no es una fila de
 * `users`, ver auth.service.ts). Guardar el criterio de agasajo, aprobar, registrar o revertir
 * una entrega y subir un comprobante fallaban con "invalid input syntax for type uuid" — nunca se
 * había guardado un cierre en producción (comprobado el 2026-11-26: 0 filas). Igual que
 * 1786500000000_personal-obligations-created-by: texto, sin llave a `users`.
 */
const COLUMNS: Array<[string, string]> = [
    ['annual_closeouts', 'frozen_by'],
    ['annual_closeouts', 'updated_by'],
    ['annual_closeout_payouts', 'created_by'],
    ['annual_closeout_payouts', 'reversed_by'],
    ['annual_closeout_payout_proofs', 'uploaded_by'],
];

export async function up(pgm: MigrationBuilder): Promise<void> {
    for (const [table, column] of COLUMNS) {
        // Borra la llave foránea de esa columna, se llame como se llame.
        pgm.sql(`
            DO $$
            DECLARE c record;
            BEGIN
              FOR c IN
                SELECT con.conname FROM pg_constraint con
                JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
                WHERE con.conrelid = '${table}'::regclass AND con.contype = 'f' AND att.attname = '${column}'
              LOOP
                EXECUTE format('ALTER TABLE ${table} DROP CONSTRAINT %I', c.conname);
              END LOOP;
            END $$;
            ALTER TABLE ${table} ALTER COLUMN ${column} TYPE VARCHAR(100) USING ${column}::text;
        `);
    }
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    // Lo que no sea un UUID (p. ej. 'admin') se pierde: vuelve a NULL.
    for (const [table, column] of COLUMNS) {
        pgm.sql(`
            ALTER TABLE ${table} ALTER COLUMN ${column} TYPE UUID USING
              CASE WHEN ${column} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN ${column}::uuid END;
            ALTER TABLE ${table} ADD FOREIGN KEY (${column}) REFERENCES users(id) ON DELETE SET NULL;
        `);
    }
}
