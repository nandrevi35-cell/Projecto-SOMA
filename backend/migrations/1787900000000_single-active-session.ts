import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    CREATE TABLE auth_active_sessions (
      subject text PRIMARY KEY,
      session_id uuid NOT NULL,
      expires_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT NOW()
    );
  `);
}

export async function down(): Promise<void> {
  throw new Error(
    'La reversión elimina el control de sesiones; requiere revisión explícita.',
  );
}
