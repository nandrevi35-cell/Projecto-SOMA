import { MigrationBuilder } from 'node-pg-migrate';

// Un mensaje de texto de WhatsApp enviado SEPARADO de la foto del comprobante (antes o
// después) hoy se pierde por completo -- el webhook de n8n solo reenvía mensajes con
// imagen (ver ReceiptsWebhookController). Esta tabla guarda esos mensajes de texto
// sueltos para poder correlacionarlos con un comprobante cercano del mismo teléfono
// (ver ReceiptsTextWebhookService) y usarlos como pista de a quién corresponde cada
// parte de un pago -- nunca decide sola, solo acota qué combinación de cargos probar.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE whatsapp_text_messages (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            message_id VARCHAR(100) NOT NULL UNIQUE,
            phone VARCHAR(20) NOT NULL,
            text TEXT NOT NULL,
            received_at TIMESTAMP NOT NULL DEFAULT NOW(),
            linked_intake_id UUID REFERENCES whatsapp_receipt_intakes(id) ON DELETE SET NULL,
            created_at TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX whatsapp_text_messages_phone_idx ON whatsapp_text_messages(phone);
        CREATE INDEX whatsapp_text_messages_received_at_idx ON whatsapp_text_messages(received_at);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`DROP TABLE IF EXISTS whatsapp_text_messages;`);
}
