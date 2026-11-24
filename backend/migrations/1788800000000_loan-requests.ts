import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Solicitudes de préstamo (docs/solicitudes-de-prestamo.md).
 *
 * El socio pide monto y plazo desde su panel; la administración aprueba (con el monto y el
 * plazo que pidió o con cambios) o rechaza con un motivo. Aprobar crea el préstamo por el
 * camino de siempre (LoansService.createLoan) en la misma transacción y guarda su `loan_id`.
 *
 * - Una sola solicitud `pending` por socio y grupo: índice único parcial, así ni dos clics
 *   ni dos pestañas pueden dejar dos abiertas.
 * - `interest_rate` es la tasa vigente que vio el socio al pedir; el préstamo usa la tasa
 *   vigente al aprobar (si cambió, el aviso al socio lo explica).
 * - `resolved_by` es texto, no uuid: la administración inicia sesión como 'admin', que no es
 *   una fila de `users`; si cancela el socio, guarda su id.
 * - `loan_id` queda en NULL si luego se elimina un préstamo registrado por error (deleteLoan
 *   solo borra préstamos sin dinero); la solicitud sigue como 'approved' en el historial.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS loan_requests (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id uuid NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            amount numeric(10,2) NOT NULL CHECK (amount > 0),
            term_months integer NOT NULL CHECK (term_months BETWEEN 1 AND 12),
            interest_rate numeric(5,2) NOT NULL CHECK (interest_rate >= 0),
            reason varchar(500),
            status varchar(16) NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
            approved_amount numeric(10,2) CHECK (approved_amount > 0),
            approved_term_months integer CHECK (approved_term_months BETWEEN 1 AND 12),
            resolution_note varchar(500),
            resolved_by varchar(100),
            resolved_at timestamptz,
            loan_id uuid REFERENCES loans(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT loan_requests_resolved_check CHECK ((status = 'pending') = (resolved_at IS NULL)),
            CONSTRAINT loan_requests_rejected_reason_check CHECK (status <> 'rejected' OR resolution_note IS NOT NULL),
            CONSTRAINT loan_requests_approved_terms_check
                CHECK (status <> 'approved' OR (approved_amount IS NOT NULL AND approved_term_months IS NOT NULL))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_loan_requests_one_pending
            ON loan_requests (group_id, user_id) WHERE status = 'pending';
        CREATE INDEX IF NOT EXISTS idx_loan_requests_group_status
            ON loan_requests (group_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_loan_requests_user
            ON loan_requests (user_id, created_at DESC);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`DROP TABLE IF EXISTS loan_requests;`);
}
