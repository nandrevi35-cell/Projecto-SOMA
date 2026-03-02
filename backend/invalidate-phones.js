const { Pool } = require('pg');

const pool = new Pool({
    connectionString: 'postgresql://nixjosue:***ELIMINADO***@localhost:5432/SOMAdb'
});

async function invalidatePhones() {
    console.log('🚫 Invalidating all phone numbers...');
    try {
        const res = await pool.query("UPDATE users SET telefono = '0000000000'");
        console.log(`✅ Updated ${res.rowCount} users. All phones set to 0000000000.`);
    } catch (e) {
        console.error('Error:', e);
    } finally {
        await pool.end();
    }
}

invalidatePhones();
