import { MigrationBuilder } from 'node-pg-migrate';

// El código de recuperación de contraseña se guardaba en texto plano (VARCHAR(6)). Ahora se
// guarda su HMAC-SHA256 (64 hex, ver AuthService.hashRecoveryCode). Se borran los códigos
// vigentes en texto plano: dejarían de validar igual y caducan en 15 minutos; quien lo
// necesite pide uno nuevo.
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    ALTER TABLE users ALTER COLUMN recovery_token TYPE VARCHAR(64);
    UPDATE users SET recovery_token = NULL, recovery_expires_at = NULL WHERE recovery_token IS NOT NULL;
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    UPDATE users SET recovery_token = NULL, recovery_expires_at = NULL WHERE recovery_token IS NOT NULL;
    ALTER TABLE users ALTER COLUMN recovery_token TYPE VARCHAR(6);
  `);
}
