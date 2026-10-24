import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Reconcilia las migraciones con el esquema REAL de producción.
 *
 * Producción recibió cambios a mano (scripts sueltos como add-slug-migration.js) que ninguna
 * migración registraba. Comparando el esquema de producción con uno creado desde cero por
 * las 52 migraciones (2026-10-24) faltaban columnas que el código usa — una base nueva
 * (staging, CI, restauración en otro servidor) no podía registrar pagos ni buscar grupos por
 * slug — índices y el comportamiento ON DELETE de dos claves foráneas.
 *
 * Todo es idempotente. Los tipos, nombres de índices y reglas ON DELETE son exactamente los
 * de producción, que es la referencia; aplicada sobre una copia restaurada de producción no
 * cambió nada salvo un índice que al revés faltaba allí (idx_member_settlements_group_user,
 * de la migración 1785100000000 aplicada a mano en su día).
 *
 * Diferencias que quedan a propósito (no afectan al código):
 * - users.email: UNIQUE en una base nueva, pero producción tiene 3 correos repetidos; no se
 *   impone ahí para no fallar ni tocar datos.
 * - Nulabilidad/defaults de algunas columnas monetarias y expresiones CHECK equivalentes
 *   escritas distinto.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE savings_groups ADD COLUMN IF NOT EXISTS slug VARCHAR(255);
        CREATE UNIQUE INDEX IF NOT EXISTS savings_groups_slug_key ON savings_groups (slug);

        ALTER TABLE charges ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP;

        ALTER TABLE vouchers
            ADD COLUMN IF NOT EXISTS origin_name VARCHAR(255),
            ADD COLUMN IF NOT EXISTS origin_account VARCHAR(100),
            ADD COLUMN IF NOT EXISTS destination_name VARCHAR(255),
            ADD COLUMN IF NOT EXISTS destination_account VARCHAR(100),
            ADD COLUMN IF NOT EXISTS raw_text TEXT;

        CREATE INDEX IF NOT EXISTS idx_charges_loan_id ON charges (loan_id);
        CREATE INDEX IF NOT EXISTS idx_voucher_allocations_charge_id ON voucher_allocations (charge_id);
        CREATE INDEX IF NOT EXISTS idx_voucher_allocations_voucher_id ON voucher_allocations (voucher_id);
        CREATE INDEX IF NOT EXISTS idx_vouchers_date ON vouchers (date);
        CREATE INDEX IF NOT EXISTS idx_vouchers_group_id ON vouchers (group_id);
        CREATE INDEX IF NOT EXISTS idx_member_settlements_group_user ON member_settlements (group_id, user_id, settled_at DESC);

        -- Producción borra en cascada los cargos de un préstamo y los comprobantes de un grupo;
        -- la migración base los dejaba con SET NULL. Solo se recrea la FK si su regla difiere
        -- (en producción ya es CASCADE: no-op).
        DO $$
        DECLARE r record;
        BEGIN
            FOR r IN
                SELECT c.conname, c.conrelid::regclass AS tbl, a.attname AS col, c.confrelid::regclass AS ref
                FROM pg_constraint c
                JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
                WHERE c.contype = 'f' AND c.confdeltype <> 'c'
                  AND ((c.conrelid = 'charges'::regclass AND a.attname = 'loan_id')
                    OR (c.conrelid = 'vouchers'::regclass AND a.attname = 'group_id'))
            LOOP
                EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
                EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s(id) ON DELETE CASCADE',
                    r.tbl, r.conname, r.col, r.ref);
            END LOOP;
        END $$;
    `);
}

// Irreversible a propósito: estas columnas e índices existen en producción y el código los
// usa; revertir rompería la app.
export async function down(): Promise<void> {}
