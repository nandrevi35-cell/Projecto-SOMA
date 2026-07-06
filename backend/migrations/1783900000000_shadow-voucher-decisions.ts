import { MigrationBuilder } from 'node-pg-migrate';

// Modo sombra: el pipeline completo (OCR -> resolución de teléfono -> asignación
// propuesta) corre para cada comprobante entrante, pero en vez de aplicar el pago
// real (charges/voucher_allocations) o mandar una respuesta por WhatsApp, guarda acá
// qué habría hecho. Sirve para comparar contra lo que el admin termina registrando
// manualmente y calibrar el umbral de confianza antes de dejar que esto mueva dinero
// real -- ver plan de "registro automático de comprobantes".
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS shadow_voucher_decisions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            intake_id UUID NOT NULL UNIQUE REFERENCES whatsapp_receipt_intakes(id) ON DELETE CASCADE,
            phone_match_count INTEGER NOT NULL DEFAULT 0,
            matched_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            matched_group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            receipt_type TEXT,
            confidence_score NUMERIC(5,4),
            parsed_amount NUMERIC(10,2),
            parsed_date TEXT,
            parsed_bank_name TEXT,
            parsed_transaction_id TEXT,
            allocation_strategy TEXT,
            proposed_allocations JSONB NOT NULL DEFAULT '[]'::jsonb,
            leftover_amount NUMERIC(10,2),
            raw_ocr_text TEXT,
            decided_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_shadow_voucher_decisions_matched_user ON shadow_voucher_decisions(matched_user_id);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS shadow_voucher_decisions;
    `);
}
