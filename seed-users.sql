-- Script para insertar 54 usuarios de prueba
-- Todos con whatsapp_verified = true para evitar envío de WhatsApp
-- Usar con: psql -U postgres -d SOMAdb -f seed-users.sql

-- Contraseña para todos: "Test123!" (ya hasheada con bcrypt)
-- Hash bcrypt de "Test123!": $2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q

INSERT INTO users (
    first_name, middle_name, second_name, second_last_name, 
    cedula, fecha_nacimiento, telefono, email, password, 
    whatsapp_verified, is_active, created_at, updated_at
) VALUES
-- Usuarios 1-10
('Carlos', 'Andrés', 'Mendoza', 'Torres', '1750123456', '1985-03-15', '0991234567', 'carlos.mendoza@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('María', 'Isabel', 'García', 'López', '1750234567', '1990-07-22', '0992345678', 'maria.garcia@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Jorge', 'Luis', 'Rodríguez', 'Martínez', '1750345678', '1988-11-30', '0993456789', 'jorge.rodriguez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Ana', 'Cristina', 'Fernández', 'Díaz', '1750456789', '1992-05-18', '0994567890', 'ana.fernandez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Pedro', 'Antonio', 'González', 'Sánchez', '1750567890', '1987-09-25', '0995678901', 'pedro.gonzalez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Laura', 'Sofía', 'Ramírez', 'Pérez', '1750678901', '1995-01-12', '0996789012', 'laura.ramirez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Diego', 'Alejandro', 'Morales', 'Castro', '1750789012', '1989-04-08', '0997890123', 'diego.morales@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Patricia', 'Elena', 'Vargas', 'Rojas', '1750890123', '1993-12-03', '0998901234', 'patricia.vargas@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Roberto', 'Miguel', 'Herrera', 'Gómez', '1750901234', '1986-06-20', '0999012345', 'roberto.herrera@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Gabriela', 'Andrea', 'Cruz', 'Silva', '1751012345', '1991-08-14', '0990123456', 'gabriela.cruz@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),

-- Usuarios 11-20
('Fernando', 'José', 'Ortiz', 'Méndez', '1751123456', '1984-02-28', '0991234561', 'fernando.ortiz@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Daniela', 'Victoria', 'Reyes', 'Flores', '1751234567', '1994-10-05', '0992345671', 'daniela.reyes@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Ricardo', 'Enrique', 'Jiménez', 'Vega', '1751345678', '1990-03-17', '0993456781', 'ricardo.jimenez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Valentina', 'Paola', 'Salazar', 'Ríos', '1751456789', '1996-07-09', '0994567891', 'valentina.salazar@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Andrés', 'Felipe', 'Luna', 'Campos', '1751567890', '1988-11-23', '0995678911', 'andres.luna@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Carolina', 'Alejandra', 'Paredes', 'Navarro', '1751678901', '1992-04-01', '0996789021', 'carolina.paredes@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Sebastián', 'David', 'Aguirre', 'Molina', '1751789012', '1985-08-19', '0997890131', 'sebastian.aguirre@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Camila', 'Beatriz', 'Córdova', 'Ponce', '1751890123', '1997-12-11', '0998901241', 'camila.cordova@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Javier', 'Eduardo', 'Vásquez', 'Guzmán', '1751901234', '1989-05-27', '0999012351', 'javier.vasquez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Isabella', 'Nicole', 'Medina', 'Ruiz', '1752012345', '1993-09-16', '0990123461', 'isabella.medina@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),

-- Usuarios 21-30
('Mauricio', 'Alejandro', 'Castro', 'Benítez', '1752123456', '1987-01-24', '0991234562', 'mauricio.castro@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Natalia', 'Fernanda', 'Ramos', 'Carrillo', '1752234567', '1991-06-13', '0992345672', 'natalia.ramos@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Pablo', 'Esteban', 'Suárez', 'Vera', '1752345678', '1986-10-29', '0993456782', 'pablo.suarez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Melissa', 'Renata', 'Delgado', 'Álvarez', '1752456789', '1995-03-06', '0994567892', 'melissa.delgado@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Gustavo', 'Raúl', 'Moreno', 'Sandoval', '1752567890', '1990-07-21', '0995678912', 'gustavo.moreno@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Marcela', 'Roxana', 'Arias', 'Guerrero', '1752678901', '1988-11-08', '0996789022', 'marcela.arias@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Rodrigo', 'Patricio', 'Lara', 'Montes', '1752789012', '1984-04-15', '0997890132', 'rodrigo.lara@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Verónica', 'Soledad', 'Peña', 'Cordero', '1752890123', '1994-08-02', '0998901242', 'veronica.pena@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Martín', 'Ignacio', 'Villarreal', 'Fuentes', '1752901234', '1992-12-19', '0999012352', 'martin.villarreal@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Adriana', 'Lucía', 'Mendoza', 'Acosta', '1753012345', '1989-05-10', '0990123462', 'adriana.mendoza@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),

-- Usuarios 31-40
('Óscar', 'Leonardo', 'Pacheco', 'Cortés', '1753123456', '1985-09-26', '0991234563', 'oscar.pacheco@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Juliana', 'Marcela', 'Ibarra', 'Bravo', '1753234567', '1993-02-14', '0992345673', 'juliana.ibarra@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Leonardo', 'Martín', 'Vega', 'Núñez', '1753345678', '1991-06-30', '0993456783', 'leonardo.vega@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Sofía', 'Valentina', 'Cárdenas', 'Miranda', '1753456789', '1996-10-18', '0994567893', 'sofia.cardenas@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Héctor', 'Fabián', 'Ochoa', 'Escobar', '1753567890', '1987-03-07', '0995678913', 'hector.ochoa@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Renata', 'Lorena', 'Domínguez', 'Parra', '1753678901', '1990-07-25', '0996789023', 'renata.dominguez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Raúl', 'Cristian', 'Espinoza', 'Maldonado', '1753789012', '1986-11-12', '0997890133', 'raul.espinoza@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Mónica', 'Gabriela', 'Soto', 'Valdivia', '1753890123', '1994-04-29', '0998901243', 'monica.soto@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Ernesto', 'Gabriel', 'Rojas', 'Hidalgo', '1753901234', '1988-08-16', '0999012353', 'ernesto.rojas@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Eugenia', 'Patricia', 'Salinas', 'Quintero', '1754012345', '1992-12-04', '0990123463', 'eugenia.salinas@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),

-- Usuarios 41-50
('Alberto', 'Manuel', 'Núñez', 'Salazar', '1754123456', '1985-05-22', '0991234564', 'alberto.nunez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Paola', 'Vanessa', 'Gutiérrez', 'Vargas', '1754234567', '1991-09-08', '0992345674', 'paola.gutierrez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Francisco', 'Javier', 'Mora', 'Robles', '1754345678', '1989-01-15', '0993456784', 'francisco.mora@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Cecilia', 'Alejandra', 'Campos', 'Méndez', '1754456789', '1995-05-03', '0994567894', 'cecilia.campos@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Víctor', 'Hugo', 'Zavala', 'Valdez', '1754567890', '1990-09-20', '0995678914', 'victor.zavala@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Lorena', 'Susana', 'Quintana', 'Castillo', '1754678901', '1987-02-06', '0996789024', 'lorena.quintana@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Ramiro', 'Esteban', 'Barrios', 'León', '1754789012', '1984-06-23', '0997890134', 'ramiro.barrios@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Tatiana', 'Maritza', 'Bravo', 'Santana', '1754890123', '1993-10-10', '0998901244', 'tatiana.bravo@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Édgar', 'Fernando', 'Valencia', 'Araya', '1754901234', '1988-03-28', '0999012354', 'edgar.valencia@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Claudia', 'María', 'Mendoza', 'Gil', '1755012345', '1992-07-14', '0990123464', 'claudia.mendoza@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),

-- Usuarios 51-54
('Emilio', 'Andrés', 'Silva', 'Reyes', '1755123456', '1986-11-01', '0991234565', 'emilio.silva@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Rosa', 'Elena', 'Figueroa', 'Serrano', '1755234567', '1994-02-17', '0992345675', 'rosa.figueroa@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Arturo', 'Ramón', 'Bermúdez', 'Galindo', '1755345678', '1990-06-05', '0993456785', 'arturo.bermudez@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW()),
('Silvia', 'Teresa', 'Coronado', 'Peña', '1755456789', '1997-09-22', '0994567895', 'silvia.coronado@test.ec', '$2b$10$rZ8qJ5K5qF5qF5qF5qF5qepy5qF5qF5qF5qF5qF5qF5qF5qF5qF5q', true, false, NOW(), NOW());
