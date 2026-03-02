const { Pool } = require('pg');

const pool = new Pool({
    connectionString: 'postgresql://nixjosue:***ELIMINADO***@localhost:5432/SOMAdb'
});

async function run() {
    try {
        console.log('🔌 Connecting to database...');
        await pool.query('ALTER TABLE savings_groups ADD COLUMN IF NOT EXISTS slug VARCHAR(255) UNIQUE;');
        console.log('✅ Success: "slug" column added to "savings_groups".');
    } catch (e) {
        console.error('❌ Error executing migration:', e.message);
    } finally {
        await pool.end();
    }
}

run();
