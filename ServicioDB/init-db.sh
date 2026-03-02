#!/bin/bash
set -e

# Crear bases de datos adicionales para n8n y tu proyecto
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
	CREATE DATABASE n8n;
	CREATE DATABASE SOMAdb;
	GRANT ALL PRIVILEGES ON DATABASE n8n TO nixjosue;
	GRANT ALL PRIVILEGES ON DATABASE SOMAdb TO nixjosue;
EOSQL
