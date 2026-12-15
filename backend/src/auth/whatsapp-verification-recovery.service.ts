import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { WhatsAppService } from '../whatsapp.service';
import { MessageQueueService } from '../humanization/message-queue.service';
import { AuthService, normalizeEcuadorMobile } from './auth.service';
import { EvolutionMessageRecord, extractVerificationRequests } from './whatsapp-verification-recovery';

// Tiempo que se le da a n8n para procesar el mensaje antes de que el respaldo lo mire.
export const RECOVERY_GRACE_SECONDS = 90;
// Registros más viejos que esto ya no se buscan (el aviso al administrador los cubre).
export const RECOVERY_WINDOW_HOURS = 72;

/**
 * Respaldo de la verificación del número (docs/verificacion-de-whatsapp.md). Cada 2 minutos,
 * SOLO si hay cuentas recientes sin verificar, lee en Evolution los mensajes «Mi cédula es…»
 * y verifica con la misma regla que el webhook de n8n (el mensaje tiene que venir del número
 * registrado). Responde al socio únicamente cuando ESTA pasada lo verificó (UPDATE condicional
 * en AuthService.verifyWhatsappNumber): si n8n ya lo hizo, no hay doble respuesta. Un número
 * distinto no recibe nada desde aquí: n8n ya le contestó o el aviso de cuenta sin verificar
 * (OperationalMonitorService) se lo deja al administrador.
 */
@Injectable()
export class WhatsappVerificationRecoveryService {
  private readonly logger = new Logger(WhatsappVerificationRecoveryService.name);
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly whatsapp: WhatsAppService,
    @Optional() private readonly messageQueue?: MessageQueueService,
  ) {}

  @Cron('*/2 * * * *', { name: 'whatsapp-verification-recovery' })
  async run(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.recover(now);
    } catch (cause) {
      this.logger.warn(`No se pudo revisar verificaciones pendientes en Evolution: ${String(cause)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async recover(now: Date): Promise<number> {
    const pending = await this.db.query(
      `SELECT cedula, EXTRACT(EPOCH FROM created_at)::float8 AS created_epoch
         FROM users
        WHERE whatsapp_verified = false AND COALESCE(is_soma, false) = false
          AND cedula IS NOT NULL
          AND created_at > $1::timestamptz - make_interval(hours => $2)`,
      [now.toISOString(), RECOVERY_WINDOW_HOURS],
    );
    const rows = pending.rows as Array<{ cedula: string; created_epoch: number }>;
    if (!rows.length) return 0;

    const cedulas = new Set(rows.map((r) => r.cedula));
    const oldest = Math.min(...rows.map((r) => Number(r.created_epoch) * 1000));
    // Desde 10 min antes del registro más viejo pendiente (relojes y quien escribe muy rápido).
    const from = new Date(oldest - 10 * 60_000);
    const to = new Date(now.getTime() - RECOVERY_GRACE_SECONDS * 1000);
    if (to <= from) return 0;

    const records = (await this.whatsapp.findMessagesBetween(from, to)) as EvolutionMessageRecord[];
    let verified = 0;
    const handled = new Set<string>();
    for (const request of extractVerificationRequests(records)) {
      if (!cedulas.has(request.cedula) || handled.has(request.cedula)) continue;
      const reply = await this.auth.verifyWhatsappNumber({ cedula: request.cedula, phone: request.phone, via: 'respaldo' });
      if (reply.status !== 'success') continue;
      handled.add(request.cedula);
      verified++;
      this.logger.log(`Verificación recuperada desde Evolution (mensaje ${request.messageId}): n8n no la había procesado`);
      const phone = normalizeEcuadorMobile(request.phone);
      if (phone && this.messageQueue) {
        await this.messageQueue.enqueue(phone, reply.text);
        void this.whatsapp.markChatRead(phone);
      }
    }
    return verified;
  }
}
