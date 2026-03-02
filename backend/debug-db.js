const { Client } = require('pg');

const client = new Client({
    host: 'localhost',
    port: 5432,
    user: 'nixjosue',
    password: '***ELIMINADO***',
    database: 'SOMAdb',
});

async function run() {
    console.log("Connecting...");
    try {
        await client.connect();
        console.log("Connected.");

        // Check columns
        const cols = await client.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'users';");
        console.log("Columns:", cols.rows.map(r => r.column_name).join(', '));

        // Check rows
        const res = await client.query('SELECT id, first_name, cedula, whatsapp_verified, is_active FROM users');
        console.table(res.rows);
    } catch (e) {
        console.error("Error:", e);
    } finally {
        await client.end();
    }
}

run();
