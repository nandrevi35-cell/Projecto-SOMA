import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Propuestas de préstamo por WhatsApp, de una en una (docs/sugerencias-de-prestamo.md §6). SOMA
 * le pregunta a UN socio por grupo a la vez si le interesa el préstamo que lo lleva al umbral
 * del cierre; espera su respuesta (1, 2 o NO) hasta `expires_at` y recién entonces le pregunta
 * al siguiente. Cada socio, una vez por ronda (`period`, el mes) y modo.
 *
 * status:
 *   asked     → pregunta enviada, esperando respuesta (a lo sumo una por grupo y modo).
 *   accepted  → eligió una opción: se creó la solicitud (`loan_request_id`; en prueba, ninguna).
 *   declined  → respondió que no.
 *   expired   → no respondió a tiempo.
 *   failed    → eligió, pero la solicitud no se pudo crear (`note` dice por qué).
 *
 * `reply_keys`: teléfonos (phoneKey) o chats que recibieron la pregunta; una respuesta desde
 * cualquiera de ellos cuenta (el socio o su jefe de familia; en prueba, la administración).
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS loan_suggestion_offers (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            period TEXT NOT NULL CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
            mode TEXT NOT NULL CHECK (mode IN ('live', 'test')),
            options JSONB NOT NULL,
            gap NUMERIC(12,2) NOT NULL,
            status TEXT NOT NULL DEFAULT 'asked' CHECK (status IN ('asked', 'accepted', 'declined', 'expired', 'failed')),
            reply_keys TEXT[] NOT NULL DEFAULT '{}',
            asked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            expires_at TIMESTAMPTZ NOT NULL,
            closed_at TIMESTAMPTZ,
            answer_text TEXT,
            chosen_option SMALLINT,
            loan_request_id UUID REFERENCES loan_requests(id) ON DELETE SET NULL,
            note TEXT,
            CHECK ((status = 'asked') = (closed_at IS NULL))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS loan_suggestion_offers_one_open
            ON loan_suggestion_offers (group_id, mode) WHERE status = 'asked';
        CREATE UNIQUE INDEX IF NOT EXISTS loan_suggestion_offers_once_per_round
            ON loan_suggestion_offers (group_id, user_id, period, mode);
        CREATE INDEX IF NOT EXISTS loan_suggestion_offers_reply_idx
            ON loan_suggestion_offers USING GIN (reply_keys) WHERE status = 'asked';
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('DROP TABLE IF EXISTS loan_suggestion_offers;');
}
