import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Efectivo en la gestión personal (docs/efectivo.md): cada movimiento dice de qué cuenta sale o a
 * cuál entra (`bank` el banco, `cash` el efectivo). Retirar y depositar son dos movimientos con el
 * mismo `transfer_id` (sale de una cuenta y entra a la otra) que no cuentan como ingreso ni gasto.
 * El efectivo es opcional por persona (`cash_enabled`) y tiene su propio saldo inicial.
 */
export function up(pgm: MigrationBuilder): void {
    pgm.sql(`
        ALTER TABLE personal_transactions
            ADD COLUMN IF NOT EXISTS account VARCHAR(8) NOT NULL DEFAULT 'bank',
            ADD COLUMN IF NOT EXISTS transfer_id UUID;
        ALTER TABLE personal_transactions
            ADD CONSTRAINT personal_transactions_account_check CHECK (account IN ('bank', 'cash')),
            ADD CONSTRAINT personal_transactions_transfer_category_check CHECK (transfer_id IS NULL OR category_id IS NULL);
        CREATE INDEX IF NOT EXISTS idx_personal_transactions_transfer
            ON personal_transactions(transfer_id) WHERE transfer_id IS NOT NULL;

        ALTER TABLE personal_profiles
            ADD COLUMN IF NOT EXISTS cash_enabled BOOLEAN NOT NULL DEFAULT false,
            ADD COLUMN IF NOT EXISTS cash_opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS cash_opening_on DATE;
        ALTER TABLE personal_profiles
            ADD CONSTRAINT personal_profiles_cash_opening_check CHECK (cash_opening_balance >= 0);
    `);
}

export function down(pgm: MigrationBuilder): void {
    pgm.sql(`
        ALTER TABLE personal_profiles
            DROP CONSTRAINT IF EXISTS personal_profiles_cash_opening_check,
            DROP COLUMN IF EXISTS cash_opening_on,
            DROP COLUMN IF EXISTS cash_opening_balance,
            DROP COLUMN IF EXISTS cash_enabled;
        DROP INDEX IF EXISTS idx_personal_transactions_transfer;
        ALTER TABLE personal_transactions
            DROP CONSTRAINT IF EXISTS personal_transactions_transfer_category_check,
            DROP CONSTRAINT IF EXISTS personal_transactions_account_check,
            DROP COLUMN IF EXISTS transfer_id,
            DROP COLUMN IF EXISTS account;
    `);
}
