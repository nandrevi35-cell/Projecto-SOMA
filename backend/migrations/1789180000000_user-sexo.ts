import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Sexo de cada persona (F/M), para nombrar los parentescos («madre» o «padre») sin preguntarlo
 * cada vez (docs/familias-y-avales.md). Se pide al registrarse y se edita en Miembros.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`ALTER TABLE users ADD COLUMN IF NOT EXISTS sexo TEXT CHECK (sexo IN ('F', 'M'));`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql('ALTER TABLE users DROP COLUMN IF EXISTS sexo;');
}
