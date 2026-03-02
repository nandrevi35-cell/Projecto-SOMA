// Migration script to create charges table
// Run with: node create-charges-table.js

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
    connectionString: process.env.DATABASE_URL
});

async function createChargesTable() {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Create charges table
        await client.query(`
            CREATE TABLE IF NOT EXISTS charges (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                type VARCHAR(50) NOT NULL DEFAULT 'fee',
                amount DECIMAL(10, 2) NOT NULL,
                due_date TIMESTAMP NOT NULL,
                period VARCHAR(20),
                status VARCHAR(50) DEFAULT 'pending',
                paid_at TIMESTAMP,
                paid_amount DECIMAL(10, 2),
                fine_amount DECIMAL(10, 2) DEFAULT 0,
                notes TEXT,
                created_at TIMESTAMP DEFAULT NOW(),
                updated_at TIMESTAMP DEFAULT NOW()
            );
        `);

        // Create indexes for faster queries
        await client.query(`
            CREATE INDEX IF NOT EXISTS idx_charges_group_id ON charges(group_id);
            CREATE INDEX IF NOT EXISTS idx_charges_user_id ON charges(user_id);
            CREATE INDEX IF NOT EXISTS idx_charges_status ON charges(status);
            CREATE INDEX IF NOT EXISTS idx_charges_due_date ON charges(due_date);
            CREATE INDEX IF NOT EXISTS idx_charges_period ON charges(period);
        `);

        await client.query('COMMIT');
        console.log('✅ Charges table created successfully!');

    } catch (error) {
        await client.query('ROLLBACK');
        console.error('❌ Error creating charges table:', error);
        throw error;
    } finally {
        client.release();
        await pool.end();
    }
}

createChargesTable();
