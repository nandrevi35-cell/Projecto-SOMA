import { MigrationBuilder } from 'node-pg-migrate';

/**
 * El PDF que acompaña la bienvenida del ciclo (docs/arranque-ciclo-2027.md): ficha y reglamento
 * del grupo en un solo archivo. Uno por grupo; subirlo otra vez lo reemplaza. Se guarda en
 * Postgres como las constancias del cierre (el backend no tiene disco propio entre despliegues).
 * Aditiva: no toca ningún dato existente.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
      CREATE TABLE IF NOT EXISTS group_welcome_documents (
        group_id UUID PRIMARY KEY REFERENCES savings_groups(id) ON DELETE CASCADE,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL CHECK (mime_type = 'application/pdf'),
        file_size INTEGER NOT NULL CHECK (file_size > 0 AND file_size <= 5242880),
        sha256 TEXT NOT NULL,
        content BYTEA NOT NULL,
        uploaded_by TEXT,
        uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('DROP TABLE IF EXISTS group_welcome_documents;');
}
