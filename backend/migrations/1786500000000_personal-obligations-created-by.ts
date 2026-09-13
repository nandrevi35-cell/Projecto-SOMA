import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`ALTER TABLE personal_obligations ALTER COLUMN created_by TYPE varchar(100) USING created_by::text`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`ALTER TABLE personal_obligations ALTER COLUMN created_by TYPE uuid USING NULL`);
}
