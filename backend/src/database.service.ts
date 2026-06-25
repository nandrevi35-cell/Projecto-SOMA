import { Injectable, OnModuleInit } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

@Injectable()
export class DatabaseService implements OnModuleInit {
    private pool: Pool;

    async onModuleInit() {
        this.pool = new Pool({
            host: process.env.DB_HOST || '127.0.0.1',
            port: Number(process.env.DB_PORT) || 5432,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME || 'SOMAdb',
        });

        try {
            const client = await this.pool.connect();
            client.release();
            console.log('✅ Conectado a PostgreSQL (SOMAdb)');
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
