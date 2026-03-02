const { Client } = require('pg');

const client = new Client({
    host: 'localhost',
    port: 5432,
    user: 'nixjosue',
    password: '***ELIMINADO***',
    database: 'SOMAdb',
});

async function run() {
    console.log("Connecting to SOMAdb...");
    try {
        await client.connect();

        console.log("Adding recovery columns...");
        await client.query(`
            ALTER TABLE users 
            ADD COLUMN IF NOT EXISTS recovery_token VARCHAR(6), 
            ADD COLUMN IF NOT EXISTS recovery_expires_at TIMESTAMP;
        `);

        console.log("Migration applied successfully.");
    } catch (e) {
        console.error("Migration Error:", e);
    } finally {
        await client.end();
    }
}

run();
