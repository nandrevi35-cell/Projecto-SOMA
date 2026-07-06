import { MigrationBuilder } from 'node-pg-migrate';

// Tabla de ingesta cruda del pipeline de registro automático de comprobantes vía
// WhatsApp: cada fila es un mensaje con imagen recibido por el webhook, antes de
// resolver a qué miembro/cargo corresponde. Deliberadamente separada de `vouchers`
// (que requiere group_id/amount ya resueltos) — las fases de OCR, resolución de
// teléfono y asignación transforman una fila de acá en un voucher real, o la dejan
// sin procesar si no se puede resolver con confianza suficiente.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS whatsapp_receipt_intakes (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            message_id VARCHAR(100) NOT NULL UNIQUE,
            phone VARCHAR(20) NOT NULL,
            caption TEXT,
            image_path TEXT NOT NULL,
            mimetype VARCHAR(100),
            received_at TIMESTAMP NOT NULL DEFAULT NOW(),
            processed_at TIMESTAMP,
            voucher_id UUID REFERENCES vouchers(id) ON DELETE SET NULL,
            created_at TIMESTAMP DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_whatsapp_receipt_intakes_phone ON whatsapp_receipt_intakes(phone);
        CREATE INDEX IF NOT EXISTS idx_whatsapp_receipt_intakes_processed_at ON whatsapp_receipt_intakes(processed_at);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS whatsapp_receipt_intakes;
    `);
}
