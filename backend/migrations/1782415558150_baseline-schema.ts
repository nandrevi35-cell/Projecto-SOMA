import { ColumnDefinitions, MigrationBuilder } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

/**
 * Baseline: replica exacta del esquema que database.service.ts creaba en
 * onModuleInit() antes de introducir migraciones. A partir de aquí, todo
 * cambio de esquema debe ser una migración nueva (`npm run migrate:create`).
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE EXTENSION IF NOT EXISTS pgcrypto;

        CREATE TABLE IF NOT EXISTS users (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            first_name VARCHAR(100) NOT NULL,
            middle_name VARCHAR(100),
            second_name VARCHAR(100) NOT NULL,
            second_last_name VARCHAR(100),
            cedula VARCHAR(10) UNIQUE NOT NULL,
            fecha_nacimiento VARCHAR(20),
            telefono VARCHAR(20),
            email VARCHAR(255) UNIQUE NOT NULL,
            password VARCHAR(255) NOT NULL,
            whatsapp_verified BOOLEAN DEFAULT false,
            is_active BOOLEAN DEFAULT false,
            recovery_token VARCHAR(6),
            recovery_expires_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS savings_groups (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name VARCHAR(255) NOT NULL,
            icon VARCHAR(50),
            modules_config JSONB DEFAULT '{}'::jsonb,
            created_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS group_members (
            group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id UUID REFERENCES users(id) ON DELETE CASCADE,
            family_head_id UUID REFERENCES users(id),
            joined_at TIMESTAMP DEFAULT NOW(),
            PRIMARY KEY (group_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS loans (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id UUID REFERENCES users(id) ON DELETE CASCADE,
            amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            original_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            interest_rate NUMERIC(5,2) DEFAULT 0,
            term_months INTEGER DEFAULT 1,
            status VARCHAR(20) DEFAULT 'pending',
            notes TEXT,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS charges (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
            user_id UUID REFERENCES users(id) ON DELETE CASCADE,
            type VARCHAR(20) NOT NULL DEFAULT 'fee',
            amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            paid_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            fine_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            due_date TIMESTAMP,
            period VARCHAR(7) NOT NULL,
            status VARCHAR(20) DEFAULT 'pending',
            voucher_url TEXT,
            notes TEXT,
            loan_id UUID REFERENCES loans(id) ON DELETE SET NULL,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW(),
            UNIQUE (group_id, user_id, period, type)
        );

        CREATE TABLE IF NOT EXISTS vouchers (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL,
            url TEXT,
            amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            transaction_id VARCHAR(100),
            bank_name VARCHAR(100),
            bank_acc_origin VARCHAR(100),
            bank_acc_dest VARCHAR(100),
            notes TEXT,
            date TIMESTAMP DEFAULT NOW(),
            created_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS voucher_allocations (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
            charge_id UUID REFERENCES charges(id) ON DELETE CASCADE,
            amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            fine_amount NUMERIC(10,2) DEFAULT 0,
            created_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS extra_activities (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
            name VARCHAR(255) NOT NULL,
            unit_label VARCHAR(100) DEFAULT 'Unidades',
            term_months INTEGER DEFAULT 1,
            payment_deadline_day INTEGER DEFAULT 15,
            investment_cost NUMERIC(10,2) DEFAULT 0,
            status VARCHAR(20) DEFAULT 'active',
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS extra_activity_assignments (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            activity_id UUID REFERENCES extra_activities(id) ON DELETE CASCADE,
            user_id UUID REFERENCES users(id) ON DELETE CASCADE,
            quantity NUMERIC(10,2) DEFAULT 0,
            price_per_unit NUMERIC(10,2) DEFAULT 0,
            created_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS system_config (
            key VARCHAR(50) PRIMARY KEY,
            value JSONB NOT NULL,
            updated_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS bank_accounts (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            group_id UUID NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
            bank_name VARCHAR(100) NOT NULL,
            account_type VARCHAR(50) NOT NULL,
            account_number VARCHAR(50) NOT NULL,
            holder_name VARCHAR(255) NOT NULL,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW(),
            UNIQUE (user_id, group_id)
        );

        CREATE TABLE IF NOT EXISTS liquidity_movements (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
            type VARCHAR(10) NOT NULL CHECK (type IN ('in', 'out')),
            amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            paid_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
            description TEXT,
            period VARCHAR(7) NOT NULL,
            date TIMESTAMP DEFAULT NOW(),
            created_at TIMESTAMP DEFAULT NOW()
        );
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS liquidity_movements;
        DROP TABLE IF EXISTS bank_accounts;
        DROP TABLE IF EXISTS system_config;
        DROP TABLE IF EXISTS extra_activity_assignments;
        DROP TABLE IF EXISTS extra_activities;
        DROP TABLE IF EXISTS voucher_allocations;
        DROP TABLE IF EXISTS vouchers;
        DROP TABLE IF EXISTS charges;
        DROP TABLE IF EXISTS loans;
        DROP TABLE IF EXISTS group_members;
        DROP TABLE IF EXISTS savings_groups;
        DROP TABLE IF EXISTS users;
    `);
}
