import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Cierre de diciembre con bolsas de capital (grupos 2027+, docs/ahorro-extra.md §2.6–§2.9):
 *
 * - `annual_closeouts.rewards`: elección del admin para el fondo de premios mientras el cierre
 *   está en borrador ({ mode, winners: [{ userId, percent?, amount? }] }). Al aprobar, los montos
 *   quedan en la foto congelada (`snapshot`).
 * - `annual_closeouts.loss_coverage`: cuánto de cada préstamo o actividad que no volvió cubre el
 *   Fondo SOMA ({ "loan:<id>": centavos, "activity:<id>": centavos }).
 * - `annual_closeout_payouts`: tres componentes nuevos de cada entrega — ahorro extra, premio y
 *   lo recuperado después del cierre — y la regla de que los componentes suman el total.
 *
 * Los grupos 2026 no usan nada de esto: sus filas quedan con los valores por defecto.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE annual_closeouts
            ADD COLUMN rewards JSONB,
            ADD COLUMN loss_coverage JSONB NOT NULL DEFAULT '{}'::jsonb;

        ALTER TABLE annual_closeout_payouts
            ADD COLUMN extra_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (extra_amount >= 0),
            ADD COLUMN reward_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (reward_amount >= 0),
            ADD COLUMN recovery_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (recovery_amount >= 0);

        ALTER TABLE annual_closeout_payouts DROP CONSTRAINT annual_payout_components_match;
        ALTER TABLE annual_closeout_payouts ADD CONSTRAINT annual_payout_components_match
            CHECK (amount = fee_amount + interest_amount + agasajo_amount + extra_amount + reward_amount + recovery_amount);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    // Falla si ya hay entregas con ahorro extra, premio o recuperación (no se pierde dinero en silencio).
    pgm.sql(`
        ALTER TABLE annual_closeout_payouts DROP CONSTRAINT annual_payout_components_match;
        ALTER TABLE annual_closeout_payouts ADD CONSTRAINT annual_payout_components_match
            CHECK (amount = fee_amount + interest_amount + agasajo_amount);
        ALTER TABLE annual_closeout_payouts
            DROP COLUMN recovery_amount,
            DROP COLUMN reward_amount,
            DROP COLUMN extra_amount;
        ALTER TABLE annual_closeouts
            DROP COLUMN loss_coverage,
            DROP COLUMN rewards;
    `);
}
