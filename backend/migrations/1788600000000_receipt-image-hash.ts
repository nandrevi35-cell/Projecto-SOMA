import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Huella SHA-256 de la imagen de cada comprobante recibido por WhatsApp. La misma foto enviada
 * dos veces desde el mismo teléfono llega con dos message_id distintos y antes creaba dos
 * intakes procesados en paralelo (dos "Comprobante en revisión" al socio, una copia suelta que
 * disparaba la alerta de comprobantes sin resolver; caso real 2026-11-04). El índice único hace
 * que la segunda copia no se cree, incluso si las dos llegan al mismo tiempo. Las filas viejas
 * quedan con NULL y no participan.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`ALTER TABLE whatsapp_receipt_intakes ADD COLUMN IF NOT EXISTS image_sha256 char(64)`);
    pgm.sql(`CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_receipt_intakes_phone_image
             ON whatsapp_receipt_intakes(phone, image_sha256) WHERE image_sha256 IS NOT NULL`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('DROP INDEX IF EXISTS uq_whatsapp_receipt_intakes_phone_image');
    pgm.sql('ALTER TABLE whatsapp_receipt_intakes DROP COLUMN IF EXISTS image_sha256');
}
