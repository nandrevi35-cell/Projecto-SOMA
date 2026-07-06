import { MigrationBuilder } from 'node-pg-migrate';

// Soporte para el pipeline de registro automático de comprobantes vía WhatsApp:
// image_url/raw_ocr_text permiten auditar y reprocesar un comprobante después del hecho
// (antes se descartaban a propósito); receipt_type y confidence_score son la base del
// umbral de autonomía (alta confianza = autoaplicar, baja = cola de revisión); status y
// source distinguen un comprobante todavía sin resolver de uno ya aplicado, y si la
// aplicación fue manual (admin) o automática (pipeline de WhatsApp).
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE vouchers
            ADD COLUMN IF NOT EXISTS image_url TEXT,
            ADD COLUMN IF NOT EXISTS receipt_type TEXT NOT NULL DEFAULT 'unknown'
                CHECK (receipt_type IN ('app_screenshot', 'physical_photo', 'unknown')),
            ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(5,4),
            ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'manual'
                CHECK (status IN ('auto_matched', 'pending_review', 'needs_clarification', 'rejected', 'manual')),
            ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'admin_manual'
                CHECK (source IN ('whatsapp_auto', 'admin_manual'));
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE vouchers
            DROP COLUMN IF EXISTS image_url,
            DROP COLUMN IF EXISTS receipt_type,
            DROP COLUMN IF EXISTS confidence_score,
            DROP COLUMN IF EXISTS status,
            DROP COLUMN IF EXISTS source;
    `);
}
