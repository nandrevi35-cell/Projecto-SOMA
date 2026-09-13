import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE personal_group_links (
            user_id UUID NOT NULL REFERENCES personal_profiles(user_id) ON DELETE CASCADE,
            group_id UUID NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (user_id, group_id)
        );
        CREATE INDEX idx_personal_group_links_group ON personal_group_links(group_id);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`DROP TABLE IF EXISTS personal_group_links;`);
}
