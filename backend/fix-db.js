const { Client } = require('pg');

const client = new Client({
    host: 'localhost',
    port: 5432,
    user: 'nixjosue',
    password: '***ELIMINADO***',
    database: 'SOMAdb',
});

async function run() {
    try {
        await client.connect();

        // 1. Fix NULL is_active
        await client.query("UPDATE users SET is_active = false WHERE is_active IS NULL");
        console.log("Fixed NULL is_active columns.");

        // 2. Show all users
        const res = await client.query('SELECT first_name, cedula, whatsapp_verified, is_active FROM users');
        console.log("Current Users in DB:");
        console.table(res.rows);

    } catch (e) {
        console.error("DB Error:", e);
    } finally {
        await client.end();
    }
}

run();
