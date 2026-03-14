import { Injectable, OnModuleInit } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

@Injectable()
export class DatabaseService implements OnModuleInit {
    private pool: Pool;

    async onModuleInit() {
        this.pool = new Pool({
            host: process.env.DB_HOST || '127.0.0.1', // Standardized to loopback IP
            port: 5432,
            user: 'nixjosue',
            password: '***ELIMINADO***',
            database: 'SOMAdb',
        });

        try {
            const client = await this.pool.connect();
            client.release(); // Test connection
            console.log('✅ Conectado a PostgreSQL (SOMAdb)');

            // Crear tabla users si no existe
            await this.pool.query(`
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
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        );
      `);
            console.log('✅ Tabla users verificada (Esquema Nuevo)');

            // Migration: Ensure is_active column exists
            try {
                await this.pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT false;`);

                // RECOVERY MIGRATION
                await this.pool.query(`
                    ALTER TABLE users 
                    ADD COLUMN IF NOT EXISTS recovery_token VARCHAR(6), 
                    ADD COLUMN IF NOT EXISTS recovery_expires_at TIMESTAMP;
                `);
                console.log('✅ Esquema actualizado (Recovery v2)');
            } catch (e) {
                console.warn('⚠️ Nota sobre migración:', e.message);
            }

            // Savings Groups Schema
            await this.pool.query(`
                CREATE TABLE IF NOT EXISTS savings_groups (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    name VARCHAR(255) NOT NULL,
                    created_at TIMESTAMP DEFAULT NOW()
                );
            `);

            // Migration: Add icon column to savings_groups
            try {
                await this.pool.query(`ALTER TABLE savings_groups ADD COLUMN IF NOT EXISTS icon VARCHAR(50);`);
                console.log('✅ Columna icon agregada a savings_groups');

                // Migration: Modules Config (JSONB)
                await this.pool.query(`ALTER TABLE savings_groups ADD COLUMN IF NOT EXISTS modules_config JSONB DEFAULT '{}'::jsonb;`);
                console.log('✅ Columna modules_config agregada a savings_groups');
            } catch (e) {
                console.warn('⚠️ Nota migración schema groups:', e.message);
            }

            await this.pool.query(`
                CREATE TABLE IF NOT EXISTS group_members (
                    group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
                    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
                    joined_at TIMESTAMP DEFAULT NOW(),
                    PRIMARY KEY (group_id, user_id)
                );
            `);
            console.log('✅ Tablas de Grupos de Ahorro verificadas');

            // Migration: Family Head in group_members
            try {
                await this.pool.query(`ALTER TABLE group_members ADD COLUMN IF NOT EXISTS family_head_id UUID REFERENCES users(id);`);
                console.log('✅ Columna family_head_id agregada a group_members');
            } catch (e) {
                console.warn('⚠️ Nota migración family_head_id:', e.message);
            }

            // Vouchers & Allocations Schema
            try {
                await this.pool.query(`
                    CREATE TABLE IF NOT EXISTS vouchers (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        url TEXT,
                        amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                        notes TEXT,
                        date TIMESTAMP DEFAULT NOW(),
                        created_at TIMESTAMP DEFAULT NOW()
                    );
                `);
                await this.pool.query(`ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES savings_groups(id) ON DELETE SET NULL;`);
                await this.pool.query(`ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS transaction_id VARCHAR(100);`);
                await this.pool.query(`ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS bank_name VARCHAR(100);`);
                await this.pool.query(`ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS bank_acc_origin VARCHAR(100);`);
                await this.pool.query(`ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS bank_acc_dest VARCHAR(100);`);


                await this.pool.query(`
                    CREATE TABLE IF NOT EXISTS voucher_allocations (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        voucher_id UUID REFERENCES vouchers(id) ON DELETE CASCADE,
                        charge_id UUID REFERENCES charges(id) ON DELETE CASCADE,
                        amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                        created_at TIMESTAMP DEFAULT NOW()
                    );
                `);
                await this.pool.query(`ALTER TABLE voucher_allocations ADD COLUMN IF NOT EXISTS fine_amount NUMERIC(10,2) DEFAULT 0;`);
                console.log('✅ Tablas de Vouchers y Alocaciones verificadas');
            } catch (e) {
                console.warn('⚠️ Nota migración vouchers:', e.message);
            }

            // Loans Schema
            try {
                await this.pool.query(`
                    CREATE TABLE IF NOT EXISTS loans (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
                        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
                        amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                        original_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                        interest_rate NUMERIC(5,2) DEFAULT 0,
                        status VARCHAR(20) DEFAULT 'pending',
                        notes TEXT,
                        created_at TIMESTAMP DEFAULT NOW(),
                        updated_at TIMESTAMP DEFAULT NOW()
                    );
                `);

                await this.pool.query(`ALTER TABLE loans ADD COLUMN IF NOT EXISTS term_months INTEGER DEFAULT 1;`);
                console.log('✅ Tabla de Préstamos verificada');
            } catch (e) {
                console.warn('⚠️ Nota migración loans:', e.message);
            }

            // Extra Activities Schema
            try {
                await this.pool.query(`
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
                `);
                await this.pool.query(`
                    CREATE TABLE IF NOT EXISTS extra_activity_assignments (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        activity_id UUID REFERENCES extra_activities(id) ON DELETE CASCADE,
                        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
                        quantity NUMERIC(10,2) DEFAULT 0,
                        price_per_unit NUMERIC(10,2) DEFAULT 0,
                        created_at TIMESTAMP DEFAULT NOW()
                    );
                `);
                console.log('✅ Tablas de Actividades Extra verificadas');
            } catch (e) {
                console.warn('⚠️ Nota migración extra_activities:', e.message);
            }

            // System Config Table (for persistent settings like simulated time)
            await this.pool.query(`
                CREATE TABLE IF NOT EXISTS system_config (
                    key VARCHAR(50) PRIMARY KEY,
                    value JSONB NOT NULL,
                    updated_at TIMESTAMP DEFAULT NOW()
                );
            `);
            console.log('✅ Tabla system_config verificada');

            // Liquidity Movements Table
            try {
                await this.pool.query(`
                    CREATE TABLE IF NOT EXISTS liquidity_movements (
                        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        group_id UUID REFERENCES savings_groups(id) ON DELETE CASCADE,
                        type VARCHAR(10) NOT NULL CHECK (type IN ('in', 'out')),
                        amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                        paid_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                        description TEXT,
                        period VARCHAR(7) NOT NULL, -- YYYY-MM
                        date TIMESTAMP DEFAULT NOW(),
                        created_at TIMESTAMP DEFAULT NOW()
                    );
                `);
                console.log('✅ Tabla liquidity_movements verificada');
            } catch (e) {
                console.warn('⚠️ Nota migración liquidity_movements:', e.message);
            }

        } catch (error) {
            console.error('❌ Error conectando a PostgreSQL:', error.message);
        }
    }

    async query(text: string, params?: any[]) {
        return this.pool.query(text, params);
    }

    getPool() {
        return this.pool;
    }

    async getClient(): Promise<PoolClient> {
        return this.pool.connect();
    }
}
