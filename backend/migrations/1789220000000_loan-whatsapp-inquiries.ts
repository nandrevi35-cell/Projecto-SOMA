import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Pedidos de préstamo que llegan por WhatsApp (docs/solicitudes-de-prestamo.md → «Pedidos por
 * WhatsApp»). Los préstamos se piden desde SOMA; cuando un socio escribe «quiero un préstamo»
 * al número de SOMA se le responde con el enlace y el video que muestra cómo pedirlo, y queda
 * registrado aquí para el historial de solicitudes del grupo.
 *
 * outcome:
 *   replied          → se le envió el enlace y el video.
 *   already_pending  → ya tenía una solicitud en revisión: se le recordó en vez del enlace.
 *   repeated         → ya se le respondió hace poco (no se le vuelve a escribir).
 *   unknown_sender   → el número no es de ningún socio (no se responde).
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS loan_whatsapp_inquiries (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            text_message_id UUID REFERENCES whatsapp_text_messages(id) ON DELETE SET NULL,
            phone TEXT NOT NULL,
            user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            outcome TEXT NOT NULL CHECK (outcome IN ('replied', 'already_pending', 'repeated', 'unknown_sender')),
            notification_log_id UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS loan_whatsapp_inquiries_group_idx ON loan_whatsapp_inquiries (group_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS loan_whatsapp_inquiries_phone_idx ON loan_whatsapp_inquiries (phone, created_at DESC);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('DROP TABLE IF EXISTS loan_whatsapp_inquiries;');
}
