import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE personal_profiles (
            user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
            opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
            opening_balance_date DATE NOT NULL DEFAULT CURRENT_DATE,
            currency CHAR(3) NOT NULL DEFAULT 'USD',
            is_active BOOLEAN NOT NULL DEFAULT true,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK (currency = 'USD')
        );

        CREATE TABLE personal_categories (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES personal_profiles(user_id) ON DELETE CASCADE,
            kind VARCHAR(10) NOT NULL CHECK (kind IN ('income', 'expense')),
            name VARCHAR(80) NOT NULL,
            color VARCHAR(20) NOT NULL DEFAULT '#64748b',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (user_id, kind, name)
        );

        CREATE TABLE personal_transactions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES personal_profiles(user_id) ON DELETE RESTRICT,
            category_id UUID REFERENCES personal_categories(id) ON DELETE SET NULL,
            kind VARCHAR(10) NOT NULL CHECK (kind IN ('income', 'expense')),
            amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
            occurred_on DATE NOT NULL,
            description VARCHAR(255) NOT NULL,
            notes TEXT,
            created_by VARCHAR(100) NOT NULL,
            voided_at TIMESTAMPTZ,
            voided_by VARCHAR(100),
            void_reason TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX idx_personal_transactions_user_date
            ON personal_transactions(user_id, occurred_on DESC) WHERE voided_at IS NULL;
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`DROP TABLE IF EXISTS personal_transactions; DROP TABLE IF EXISTS personal_categories; DROP TABLE IF EXISTS personal_profiles;`);
}
