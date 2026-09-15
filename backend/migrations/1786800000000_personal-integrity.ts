import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_personal_group_links_group
            ON personal_group_links(group_id);
        ALTER TABLE personal_loan_payments
            ADD COLUMN IF NOT EXISTS request_id uuid;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_personal_loan_payments_request
            ON personal_loan_payments(loan_id, request_id)
            WHERE request_id IS NOT NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP INDEX IF EXISTS uq_personal_loan_payments_request;
        ALTER TABLE personal_loan_payments DROP COLUMN IF EXISTS request_id;
        DROP INDEX IF EXISTS uq_personal_group_links_group;
    `);
}
