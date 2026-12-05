import { MigrationBuilder } from 'node-pg-migrate';

/**
 * Árbol familiar (docs/familias-y-avales.md): medio hermanos y padrastros/hijastros como
 * parentescos propios, para cuando el otro padre o madre no está registrado.
 */
const KINDS = ['parent', 'partner', 'sibling', 'grandparent', 'uncle', 'cousin', 'in_law', 'sibling_in_law', 'other'];

export async function up(pgm: MigrationBuilder): Promise<void> {
    const kinds = [...KINDS, 'half_sibling', 'step_parent'].map((k) => `'${k}'`).join(', ');
    pgm.sql(`
        ALTER TABLE family_relationships DROP CONSTRAINT IF EXISTS family_relationships_kind_check;
        ALTER TABLE family_relationships ADD CONSTRAINT family_relationships_kind_check CHECK (kind IN (${kinds}));
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    const kinds = KINDS.map((k) => `'${k}'`).join(', ');
    pgm.sql(`
        DELETE FROM family_relationships WHERE kind IN ('half_sibling', 'step_parent');
        ALTER TABLE family_relationships DROP CONSTRAINT IF EXISTS family_relationships_kind_check;
        ALTER TABLE family_relationships ADD CONSTRAINT family_relationships_kind_check CHECK (kind IN (${kinds}));
    `);
}
