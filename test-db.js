const { Client } = require('pg');

const client = new Client({
    host: '192.168.0.178',
    port: 5432,
    user: 'nixjosue',
    password: 'black-duty',
    database: 'SOMAdb',
});

async function main() {
    try {
        console.log('Conectando a PostgreSQL...');
        await client.connect();
        console.log('Conexión exitosa!');

        // Crear tabla users
        const createTableQuery = `
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        nombres VARCHAR(255) NOT NULL,
        apellidos VARCHAR(255) NOT NULL,
        cedula VARCHAR(10) UNIQUE NOT NULL,
        "fechaNacimiento" VARCHAR(20),
        telefono VARCHAR(20),
        email VARCHAR(255) UNIQUE NOT NULL,
        whatsapp_verified BOOLEAN DEFAULT false,
        "createdAt" TIMESTAMP DEFAULT NOW(),
        "updatedAt" TIMESTAMP DEFAULT NOW()
      );
    `;

        await client.query(createTableQuery);
        console.log('Tabla users creada (si no existía)');

        // Insertar usuario de prueba
        const insertQuery = `
      INSERT INTO users (nombres, apellidos, cedula, "fechaNacimiento", telefono, email, whatsapp_verified)
      VALUES ('TEST', 'USUARIO', '1234567890', '1990-01-01', '0991234567', 'test@test.com', false)
      ON CONFLICT (cedula) DO NOTHING
      RETURNING *;
    `;

        const result = await client.query(insertQuery);
        console.log('Usuario de prueba insertado:', result.rows);

        // Verificar contenido de la tabla
        const selectQuery = `SELECT * FROM users;`;
        const selectResult = await client.query(selectQuery);
        console.log('Usuarios en la tabla:', selectResult.rows);

    } catch (err) {
        console.error('Error:', err.message);
    } finally {
        await client.end();
        console.log('Conexión cerrada.');
    }
}

main();
