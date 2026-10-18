import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Interés diario de una cuenta de interés flexible dentro de la gestión personal.
 *
 * - `personal_interest_settings`: si está activo, la tasa y qué dinero entra en la base.
 * - `personal_interest_accruals`: una fila por día hábil devengado. Guarda TODO lo que se
 *   usó para calcular (saldo base, tasa, días) para poder auditar cada centavo después, y el
 *   `bank_amount` que el banco realmente acreditó para conciliar. `UNIQUE (user_id,
 *   accrual_on)` es lo que hace idempotente al cron: dos ejecuciones no duplican un día.
 * - `bank_holidays`: feriados bancarios. El interés de un día cubre hasta el siguiente día
 *   hábil, así que un feriado entre semana cambia cuántos días cubre el pago.
 *
 * No toca movimientos ni saldos existentes.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE personal_interest_settings (
            user_id UUID PRIMARY KEY REFERENCES personal_profiles(user_id) ON DELETE CASCADE,
            enabled BOOLEAN NOT NULL DEFAULT false,
            annual_rate NUMERIC(7,4) NOT NULL DEFAULT 0.0466 CHECK (annual_rate > 0 AND annual_rate < 1),
            day_basis SMALLINT NOT NULL DEFAULT 360 CHECK (day_basis IN (360, 365)),
            include_group_capital BOOLEAN NOT NULL DEFAULT true,
            start_on DATE,
            account_label VARCHAR(80) NOT NULL DEFAULT 'Cuenta de interés flexible',
            category_id UUID REFERENCES personal_categories(id) ON DELETE SET NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE personal_interest_accruals (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES personal_profiles(user_id) ON DELETE CASCADE,
            accrual_on DATE NOT NULL,
            days SMALLINT NOT NULL CHECK (days BETWEEN 1 AND 14),
            personal_balance NUMERIC(14,2) NOT NULL,
            group_capital NUMERIC(14,2) NOT NULL DEFAULT 0,
            base_balance NUMERIC(14,2) NOT NULL,
            annual_rate NUMERIC(7,4) NOT NULL,
            day_basis SMALLINT NOT NULL,
            computed_amount NUMERIC(14,2) NOT NULL CHECK (computed_amount >= 0),
            bank_amount NUMERIC(14,2) CHECK (bank_amount IS NULL OR bank_amount >= 0),
            estimated BOOLEAN NOT NULL DEFAULT false,
            transaction_id UUID REFERENCES personal_transactions(id) ON DELETE SET NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (user_id, accrual_on)
        );
        CREATE INDEX idx_personal_interest_accruals_user_date
            ON personal_interest_accruals(user_id, accrual_on DESC);
        CREATE UNIQUE INDEX idx_personal_interest_accruals_transaction
            ON personal_interest_accruals(transaction_id) WHERE transaction_id IS NOT NULL;

        CREATE TABLE bank_holidays (
            holiday_on DATE PRIMARY KEY,
            name VARCHAR(80) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        -- Feriados nacionales de Ecuador en día laborable. Solo se incluyen los que no dejan
        -- duda; los que se trasladan por decreto (p. ej. agosto y noviembre de 2027) deben
        -- revisarse y añadirse desde la pantalla de interés cuando se conozcan.
        INSERT INTO bank_holidays (holiday_on, name) VALUES
            ('2026-01-01', 'Año Nuevo'),
            ('2026-02-16', 'Carnaval'),
            ('2026-02-17', 'Carnaval'),
            ('2026-04-03', 'Viernes Santo'),
            ('2026-05-01', 'Día del Trabajo'),
            ('2026-08-10', 'Primer Grito de Independencia'),
            ('2026-10-09', 'Independencia de Guayaquil'),
            ('2026-11-02', 'Día de Difuntos'),
            ('2026-11-03', 'Independencia de Cuenca'),
            ('2026-12-25', 'Navidad'),
            ('2027-01-01', 'Año Nuevo'),
            ('2027-02-08', 'Carnaval'),
            ('2027-02-09', 'Carnaval'),
            ('2027-03-26', 'Viernes Santo'),
            ('2027-05-24', 'Batalla de Pichincha')
        ON CONFLICT (holiday_on) DO NOTHING;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS personal_interest_accruals;
        DROP TABLE IF EXISTS personal_interest_settings;
        DROP TABLE IF EXISTS bank_holidays;
    `);
}
