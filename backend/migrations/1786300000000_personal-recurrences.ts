import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE personal_recurrences (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
            category_id UUID REFERENCES personal_categories(id) ON DELETE SET NULL,
            kind VARCHAR(10) NOT NULL CHECK (kind IN ('income', 'expense')),
            frequency VARCHAR(10) NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'yearly')),
            amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
            description VARCHAR(255) NOT NULL,
            start_on DATE NOT NULL,
            day_of_month SMALLINT CHECK (day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31),
            day_of_week SMALLINT CHECK (day_of_week IS NULL OR day_of_week BETWEEN 0 AND 6),
            end_on DATE,
            is_active BOOLEAN NOT NULL DEFAULT true,
            created_by VARCHAR(100) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK ((frequency = 'weekly' AND day_of_week IS NOT NULL AND day_of_month IS NULL) OR
                   (frequency IN ('monthly', 'yearly') AND day_of_month IS NOT NULL AND day_of_week IS NULL)),
            CHECK (end_on IS NULL OR end_on >= start_on)
        );
        CREATE INDEX idx_personal_recurrences_user ON personal_recurrences(user_id, is_active, start_on);
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`DROP TABLE IF EXISTS personal_recurrences;`);
}
