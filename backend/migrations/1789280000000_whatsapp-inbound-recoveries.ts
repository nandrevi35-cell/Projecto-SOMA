import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Respaldo general de los mensajes entrantes (docs/verificacion-de-whatsapp.md → «Todo lo que
 * llega»). Cada mensaje que n8n no le pasó al backend y que el respaldo recuperó desde
 * Evolution queda aquí UNA vez: así nunca se reprocesa dos veces (un texto reenviado tarde
 * podría responder a una propuesta de préstamo abierta después) y la administración sabe
 * cuántos se recuperaron. Tabla nueva: se puede aplicar antes del deploy.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS whatsapp_inbound_recoveries (
            message_id   TEXT PRIMARY KEY,
            kind         TEXT NOT NULL CHECK (kind IN ('image', 'text')),
            phone        TEXT,
            chat_jid     TEXT,
            sent_at      TIMESTAMPTZ,
            outcome      TEXT NOT NULL CHECK (outcome IN ('ingested', 'deduped', 'failed')),
            error        TEXT,
            recovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS whatsapp_inbound_recoveries_recovered_at_idx
            ON whatsapp_inbound_recoveries (recovered_at);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`DROP TABLE IF EXISTS whatsapp_inbound_recoveries;`);
}
