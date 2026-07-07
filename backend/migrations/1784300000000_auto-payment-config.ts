import { MigrationBuilder } from 'node-pg-migrate';

// Configuración de autonomía real por grupo (Fase 8B) -- mismo patrón que
// notification_automation_config: enabled=true por defecto (se pidió activarlo ya),
// pero queda un interruptor de apagado de emergencia sin necesitar redeploy, y un
// tope diario de seguridad para acotar el radio de impacto de cualquier bug no
// detectado en el gate de autonomía.
export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS auto_payment_config (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            group_id UUID UNIQUE REFERENCES savings_groups(id) ON DELETE CASCADE,
            enabled BOOLEAN NOT NULL DEFAULT true,
            daily_cap INTEGER NOT NULL DEFAULT 30,
            updated_at TIMESTAMP DEFAULT NOW()
        );
    `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DROP TABLE IF EXISTS auto_payment_config;
    `);
}
