import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { DatabaseService } from '../database.service';

// Readiness real: a diferencia de `charges/ping` (que solo confirma que el proceso
// responde), esto verifica que la conexión a Postgres funcione de verdad con un
// `SELECT 1`. Dokploy / un monitor externo pueden pegarle para saber si el backend está
// realmente sano (proceso vivo PERO base caída = no listo). @Public: no requiere JWT,
// para que un healthcheck no necesite credenciales.
@Controller('health')
export class HealthController {
    constructor(private readonly db: DatabaseService) { }

    @Public()
    @Get()
    async check() {
        try {
            await this.db.query('SELECT 1');
        } catch {
            // 503: el proceso responde pero la base no -- explícitamente "no listo".
            throw new ServiceUnavailableException({ status: 'error', db: 'down' });
        }
        return { status: 'ok', db: 'up', timestamp: new Date().toISOString() };
    }
}
