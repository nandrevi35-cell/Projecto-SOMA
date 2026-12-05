import { MigrationBuilder } from 'node-pg-migrate';

/**
 * A qué grupo va un comprobante cuando el teléfono está en más de un grupo
 * (docs/comprobantes-varios-grupos.md):
 * - el chat de WhatsApp de donde vino (`chat_jid`) y el grupo de WhatsApp vinculado a cada
 *   grupo de ahorro (`savings_groups.whatsapp_chat_jid`);
 * - la elección final del comprobante (`chosen_group_id` + de dónde salió);
 * - la pregunta que SOMA le hace al socio cuando no hay cómo saberlo, y su respuesta.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE whatsapp_receipt_intakes
            ADD COLUMN IF NOT EXISTS chat_jid TEXT,
            ADD COLUMN IF NOT EXISTS chosen_group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS group_choice_source TEXT;
        ALTER TABLE whatsapp_text_messages ADD COLUMN IF NOT EXISTS chat_jid TEXT;

        ALTER TABLE savings_groups ADD COLUMN IF NOT EXISTS whatsapp_chat_jid TEXT;
        CREATE UNIQUE INDEX IF NOT EXISTS savings_groups_whatsapp_chat_jid ON savings_groups (whatsapp_chat_jid) WHERE whatsapp_chat_jid IS NOT NULL;

        CREATE TABLE IF NOT EXISTS receipt_group_questions (
            intake_id UUID PRIMARY KEY REFERENCES whatsapp_receipt_intakes(id) ON DELETE CASCADE,
            phone TEXT NOT NULL,
            options JSONB NOT NULL,
            asked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            answered_at TIMESTAMPTZ,
            answer_text TEXT,
            chosen_group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS receipt_group_questions_open ON receipt_group_questions (phone, asked_at DESC) WHERE answered_at IS NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS receipt_group_questions;
        DROP INDEX IF EXISTS savings_groups_whatsapp_chat_jid;
        ALTER TABLE savings_groups DROP COLUMN IF EXISTS whatsapp_chat_jid;
        ALTER TABLE whatsapp_text_messages DROP COLUMN IF EXISTS chat_jid;
        ALTER TABLE whatsapp_receipt_intakes
            DROP COLUMN IF EXISTS group_choice_source,
            DROP COLUMN IF EXISTS chosen_group_id,
            DROP COLUMN IF EXISTS chat_jid;
    `);
}
