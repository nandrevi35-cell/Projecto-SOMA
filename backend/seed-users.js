const { Pool } = require('pg');
const bcrypt = require('bcrypt');

const pool = new Pool({
    connectionString: 'postgresql://nixjosue:***ELIMINADO***@localhost:5432/SOMAdb'
});

// Fake users - Plain password for all: Test123!
const users = [
    { first: 'Carlos', middle: 'Andrés', last: 'Mendoza', secondLast: 'Torres', cedula: '1750123456', birth: '1985-03-15', phone: '0991234567', email: 'carlos.mendoza@test.ec' },
    { first: 'María', middle: 'Isabel', last: 'García', secondLast: 'López', cedula: '1750234567', birth: '1990-07-22', phone: '0992345678', email: 'maria.garcia@test.ec' },
    { first: 'Jorge', middle: 'Luis', last: 'Rodríguez', secondLast: 'Martínez', cedula: '1750345678', birth: '1988-11-30', phone: '0993456789', email: 'jorge.rodriguez@test.ec' },
    { first: 'Ana', middle: 'Cristina', last: 'Fernández', secondLast: 'Díaz', cedula: '1750456789', birth: '1992-05-18', phone: '0994567890', email: 'ana.fernandez@test.ec' },
    { first: 'Pedro', middle: 'Antonio', last: 'González', secondLast: 'Sánchez', cedula: '1750567890', birth: '1987-09-25', phone: '0995678901', email: 'pedro.gonzalez@test.ec' },
    { first: 'Laura', middle: 'Sofía', last: 'Ramírez', secondLast: 'Pérez', cedula: '1750678901', birth: '1995-01-12', phone: '0996789012', email: 'laura.ramirez@test.ec' },
    { first: 'Diego', middle: 'Alejandro', last: 'Morales', secondLast: 'Castro', cedula: '1750789012', birth: '1989-04-08', phone: '0997890123', email: 'diego.morales@test.ec' },
    { first: 'Patricia', middle: 'Elena', last: 'Vargas', secondLast: 'Rojas', cedula: '1750890123', birth: '1993-12-03', phone: '0998901234', email: 'patricia.vargas@test.ec' },
    { first: 'Roberto', middle: 'Miguel', last: 'Herrera', secondLast: 'Gómez', cedula: '1750901234', birth: '1986-06-20', phone: '0999012345', email: 'roberto.herrera@test.ec' },
    { first: 'Gabriela', middle: 'Andrea', last: 'Cruz', secondLast: 'Silva', cedula: '1751012345', birth: '1991-08-14', phone: '0990123456', email: 'gabriela.cruz@test.ec' },

    { first: 'Fernando', middle: 'José', last: 'Ortiz', secondLast: 'Méndez', cedula: '1751123456', birth: '1984-02-28', phone: '0991234561', email: 'fernando.ortiz@test.ec' },
    { first: 'Daniela', middle: 'Victoria', last: 'Reyes', secondLast: 'Flores', cedula: '1751234567', birth: '1994-10-05', phone: '0992345671', email: 'daniela.reyes@test.ec' },
    { first: 'Ricardo', middle: 'Enrique', last: 'Jiménez', secondLast: 'Vega', cedula: '1751345678', birth: '1990-03-17', phone: '0993456781', email: 'ricardo.jimenez@test.ec' },
    { first: 'Valentina', middle: 'Paola', last: 'Salazar', secondLast: 'Ríos', cedula: '1751456789', birth: '1996-07-09', phone: '0994567891', email: 'valentina.salazar@test.ec' },
    { first: 'Andrés', middle: 'Felipe', last: 'Luna', secondLast: 'Campos', cedula: '1751567890', birth: '1988-11-23', phone: '0995678911', email: 'andres.luna@test.ec' },
    { first: 'Carolina', middle: 'Alejandra', last: 'Paredes', secondLast: 'Navarro', cedula: '1751678901', birth: '1992-04-01', phone: '0996789021', email: 'carolina.paredes@test.ec' },
    { first: 'Sebastián', middle: 'David', last: 'Aguirre', secondLast: 'Molina', cedula: '1751789012', birth: '1985-08-19', phone: '0997890131', email: 'sebastian.aguirre@test.ec' },
    { first: 'Camila', middle: 'Beatriz', last: 'Córdova', secondLast: 'Ponce', cedula: '1751890123', birth: '1997-12-11', phone: '0998901241', email: 'camila.cordova@test.ec' },
    { first: 'Javier', middle: 'Eduardo', last: 'Vásquez', secondLast: 'Guzmán', cedula: '1751901234', birth: '1989-05-27', phone: '0999012351', email: 'javier.vasquez@test.ec' },
    { first: 'Isabella', middle: 'Nicole', last: 'Medina', secondLast: 'Ruiz', cedula: '1752012345', birth: '1993-09-16', phone: '0990123461', email: 'isabella.medina@test.ec' },

    { first: 'Mauricio', middle: 'Alejandro', last: 'Castro', secondLast: 'Benítez', cedula: '1752123456', birth: '1987-01-24', phone: '0991234562', email: 'mauricio.castro@test.ec' },
    { first: 'Natalia', middle: 'Fernanda', last: 'Ramos', secondLast: 'Carrillo', cedula: '1752234567', birth: '1991-06-13', phone: '0992345672', email: 'natalia.ramos@test.ec' },
    { first: 'Pablo', middle: 'Esteban', last: 'Suárez', secondLast: 'Vera', cedula: '1752345678', birth: '1986-10-29', phone: '0993456782', email: 'pablo.suarez@test.ec' },
    { first: 'Melissa', middle: 'Renata', last: 'Delgado', secondLast: 'Álvarez', cedula: '1752456789', birth: '1995-03-06', phone: '0994567892', email: 'melissa.delgado@test.ec' },
    { first: 'Gustavo', middle: 'Raúl', last: 'Moreno', secondLast: 'Sandoval', cedula: '1752567890', birth: '1990-07-21', phone: '0995678912', email: 'gustavo.moreno@test.ec' },
    { first: 'Marcela', middle: 'Roxana', last: 'Arias', secondLast: 'Guerrero', cedula: '1752678901', birth: '1988-11-08', phone: '0996789022', email: 'marcela.arias@test.ec' },
    { first: 'Rodrigo', middle: 'Patricio', last: 'Lara', secondLast: 'Montes', cedula: '1752789012', birth: '1984-04-15', phone: '0997890132', email: 'rodrigo.lara@test.ec' },
    { first: 'Verónica', middle: 'Soledad', last: 'Peña', secondLast: 'Cordero', cedula: '1752890123', birth: '1994-08-02', phone: '0998901242', email: 'veronica.pena@test.ec' },
    { first: 'Martín', middle: 'Ignacio', last: 'Villarreal', secondLast: 'Fuentes', cedula: '1752901234', birth: '1992-12-19', phone: '0999012352', email: 'martin.villarreal@test.ec' },
    { first: 'Adriana', middle: 'Lucía', last: 'Mendoza', secondLast: 'Acosta', cedula: '1753012345', birth: '1989-05-10', phone: '0990123462', email: 'adriana.mendoza@test.ec' },

    { first: 'Óscar', middle: 'Leonardo', last: 'Pacheco', secondLast: 'Cortés', cedula: '1753123456', birth: '1985-09-26', phone: '0991234563', email: 'oscar.pacheco@test.ec' },
    { first: 'Juliana', middle: 'Marcela', last: 'Ibarra', secondLast: 'Bravo', cedula: '1753234567', birth: '1993-02-14', phone: '0992345673', email: 'juliana.ibarra@test.ec' },
    { first: 'Leonardo', middle: 'Martín', last: 'Vega', secondLast: 'Núñez', cedula: '1753345678', birth: '1991-06-30', phone: '0993456783', email: 'leonardo.vega@test.ec' },
    { first: 'Sofía', middle: 'Valentina', last: 'Cárdenas', secondLast: 'Miranda', cedula: '1753456789', birth: '1996-10-18', phone: '0994567893', email: 'sofia.cardenas@test.ec' },
    { first: 'Héctor', middle: 'Fabián', last: 'Ochoa', secondLast: 'Escobar', cedula: '1753567890', birth: '1987-03-07', phone: '0995678913', email: 'hector.ochoa@test.ec' },
    { first: 'Renata', middle: 'Lorena', last: 'Domínguez', secondLast: 'Parra', cedula: '1753678901', birth: '1990-07-25', phone: '0996789023', email: 'renata.dominguez@test.ec' },
    { first: 'Raúl', middle: 'Cristian', last: 'Espinoza', secondLast: 'Maldonado', cedula: '1753789012', birth: '1986-11-12', phone: '0997890133', email: 'raul.espinoza@test.ec' },
    { first: 'Mónica', middle: 'Gabriela', last: 'Soto', secondLast: 'Valdivia', cedula: '1753890123', birth: '1994-04-29', phone: '0998901243', email: 'monica.soto@test.ec' },
    { first: 'Ernesto', middle: 'Gabriel', last: 'Rojas', secondLast: 'Hidalgo', cedula: '1753901234', birth: '1988-08-16', phone: '0999012353', email: 'ernesto.rojas@test.ec' },
    { first: 'Eugenia', middle: 'Patricia', last: 'Salinas', secondLast: 'Quintero', cedula: '1754012345', birth: '1992-12-04', phone: '0990123463', email: 'eugenia.salinas@test.ec' },

    { first: 'Alberto', middle: 'Manuel', last: 'Núñez', secondLast: 'Salazar', cedula: '1754123456', birth: '1985-05-22', phone: '0991234564', email: 'alberto.nunez@test.ec' },
    { first: 'Paola', middle: 'Vanessa', last: 'Gutiérrez', secondLast: 'Vargas', cedula: '1754234567', birth: '1991-09-08', phone: '0992345674', email: 'paola.gutierrez@test.ec' },
    { first: 'Francisco', middle: 'Javier', last: 'Mora', secondLast: 'Robles', cedula: '1754345678', birth: '1989-01-15', phone: '0993456784', email: 'francisco.mora@test.ec' },
    { first: 'Cecilia', middle: 'Alejandra', last: 'Campos', secondLast: 'Méndez', cedula: '1754456789', birth: '1995-05-03', phone: '0994567894', email: 'cecilia.campos@test.ec' },
    { first: 'Víctor', middle: 'Hugo', last: 'Zavala', secondLast: 'Valdez', cedula: '1754567890', birth: '1990-09-20', phone: '0995678914', email: 'victor.zavala@test.ec' },
    { first: 'Lorena', middle: 'Susana', last: 'Quintana', secondLast: 'Castillo', cedula: '1754678901', birth: '1987-02-06', phone: '0996789024', email: 'lorena.quintana@test.ec' },
    { first: 'Ramiro', middle: 'Esteban', last: 'Barrios', secondLast: 'León', cedula: '1754789012', birth: '1984-06-23', phone: '0997890134', email: 'ramiro.barrios@test.ec' },
    { first: 'Tatiana', middle: 'Maritza', last: 'Bravo', secondLast: 'Santana', cedula: '1754890123', birth: '1993-10-10', phone: '0998901244', email: 'tatiana.bravo@test.ec' },
    { first: 'Édgar', middle: 'Fernando', last: 'Valencia', secondLast: 'Araya', cedula: '1754901234', birth: '1988-03-28', phone: '0999012354', email: 'edgar.valencia@test.ec' },
    { first: 'Claudia', middle: 'María', last: 'Mendoza', secondLast: 'Gil', cedula: '1755012345', birth: '1992-07-14', phone: '0990123464', email: 'claudia.mendoza@test.ec' },

    { first: 'Emilio', middle: 'Andrés', last: 'Silva', secondLast: 'Reyes', cedula: '1755123456', birth: '1986-11-01', phone: '0991234565', email: 'emilio.silva@test.ec' },
    { first: 'Rosa', middle: 'Elena', last: 'Figueroa', secondLast: 'Serrano', cedula: '1755234567', birth: '1994-02-17', phone: '0992345675', email: 'rosa.figueroa@test.ec' },
    { first: 'Arturo', middle: 'Ramón', last: 'Bermúdez', secondLast: 'Galindo', cedula: '1755345678', birth: '1990-06-05', phone: '0993456785', email: 'arturo.bermudez@test.ec' },
    { first: 'Silvia', middle: 'Teresa', last: 'Coronado', secondLast: 'Peña', cedula: '1755456789', birth: '1997-09-22', phone: '0994567895', email: 'silvia.coronado@test.ec' }
];

async function seedUsers() {
    const password = 'Test123!';
    const hashedPassword = await bcrypt.hash(password, 10);

    console.log(`🌱 Seeding ${users.length} test users...`);

    for (const user of users) {
        try {
            await pool.query(
                `INSERT INTO users (first_name, middle_name, second_name, second_last_name, cedula, fecha_nacimiento, telefono, email, password, whatsapp_verified, is_active, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, false, NOW(), NOW())
                 ON CONFLICT (cedula) DO NOTHING`,
                [user.first, user.middle, user.last, user.secondLast, user.cedula, user.birth, user.phone, user.email, hashedPassword]
            );
            console.log(`✓ ${user.first} ${user.last}`);
        } catch (error) {
            console.error(`✗ Error inserting ${user.first} ${user.last}:`, error.message);
        }
    }

    const result = await pool.query('SELECT COUNT(*) FROM users WHERE whatsapp_verified = true');
    console.log(`\n✅ Total users with whatsapp_verified = true: ${result.rows[0].count}`);

    await pool.end();
}

seedUsers().catch(console.error);
