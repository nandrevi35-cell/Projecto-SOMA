import { MigrationBuilder } from 'node-pg-migrate';

// Bug crítico encontrado en producción: los CHECK constraints de vouchers.source y
// vouchers.status nunca se ampliaron cuando la Fase 8B introdujo el valor
// 'auto_applied' -- desde que se activó la autonomía real, TODO intento de
// auto-aplicar un pago fallaba con "violates check constraint", atrapado por el catch
// genérico de AutoApplyService.tryApply() y devuelto como reason: 'internal_error'.
// El gate de criterios (Fase 8B) funcionaba perfecto; lo que nunca funcionó fue el
// INSERT final. Solo se amplía el conjunto de valores permitidos, no se toca ninguna
// fila existente.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE vouchers DROP CONSTRAINT IF EXISTS vouchers_source_check;
        ALTER TABLE vouchers ADD CONSTRAINT vouchers_source_check
            CHECK (source = ANY (ARRAY['whatsapp_auto'::text, 'admin_manual'::text, 'auto_applied'::text]));

        ALTER TABLE vouchers DROP CONSTRAINT IF EXISTS vouchers_status_check;
        ALTER TABLE vouchers ADD CONSTRAINT vouchers_status_check
            CHECK (status = ANY (ARRAY['auto_matched'::text, 'pending_review'::text, 'needs_clarification'::text, 'rejected'::text, 'manual'::text, 'auto_applied'::text]));
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        ALTER TABLE vouchers DROP CONSTRAINT IF EXISTS vouchers_source_check;
        ALTER TABLE vouchers ADD CONSTRAINT vouchers_source_check
            CHECK (source = ANY (ARRAY['whatsapp_auto'::text, 'admin_manual'::text]));

        ALTER TABLE vouchers DROP CONSTRAINT IF EXISTS vouchers_status_check;
        ALTER TABLE vouchers ADD CONSTRAINT vouchers_status_check
            CHECK (status = ANY (ARRAY['auto_matched'::text, 'pending_review'::text, 'needs_clarification'::text, 'rejected'::text, 'manual'::text]));
    `);
}
