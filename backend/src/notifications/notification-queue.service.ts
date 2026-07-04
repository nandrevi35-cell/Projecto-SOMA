import { Injectable, Logger } from '@nestjs/common';
import { WhatsAppService } from '../whatsapp.service';

interface QueuedMessage {
    phone: string;
    text: string;
    onResult: (success: boolean, error?: string) => Promise<void> | void;
}

@Injectable()
export class NotificationQueueService {
    private readonly logger = new Logger(NotificationQueueService.name);
    private queue: QueuedMessage[] = [];
    private isProcessing = false;

    // ── Parámetros de ritmo "balanceado" (anti-baneo) ──
    private readonly MIN_DELAY_S = 20;              // pausa mínima entre mensajes
    private readonly MAX_DELAY_S = 90;              // pausa máxima entre mensajes
    private readonly DAILY_CAP = 100;               // tope de envíos por día (techo de seguridad)
    private readonly MAX_CONSEC_FAILURES = 5;       // cortacircuitos: fallos seguidos antes de pausar
    private readonly PAUSE_MS = 10 * 60 * 1000;     // pausa del cortacircuitos (10 min)
    private readonly BREAK_EVERY = 12;              // cada ~N mensajes, una pausa larga tipo "descanso"

    // Estado del ritmo
    private sentToday = 0;
    private dayKey = '';
    private consecutiveFailures = 0;
    private pausedUntil = 0;
    private processedSinceBreak = 0;

    constructor(private whatsapp: WhatsAppService) { }

    /**
     * Encola un mensaje. Se procesan de uno en uno con pausas aleatorias, simulación de
     * "escribiendo", validación del número y cortacircuitos, para comportarse como una
     * persona y no como un bot ante los sistemas anti-spam de WhatsApp.
     */
    enqueue(phone: string, text: string, onResult: QueuedMessage['onResult']) {
        this.queue.push({ phone, text, onResult });
        this.logger.log(`Notification queued for ${phone}. Queue size: ${this.queue.length}`);
        if (!this.isProcessing) this.processQueue();
    }

    private ecuadorDayKey(): string {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
        }).format(new Date());
    }

    private resetDailyIfNeeded() {
        const today = this.ecuadorDayKey();
        if (today !== this.dayKey) {
            this.dayKey = today;
            this.sentToday = 0;
        }
    }

    private async processQueue() {
        if (this.queue.length === 0) {
            this.isProcessing = false;
            this.logger.log('Notification queue empty. Processing stopped.');
            return;
        }
        this.isProcessing = true;

        // Cortacircuitos: si venimos de muchos fallos seguidos (instance caído/baneado),
        // pausamos para no seguir golpeando.
        const now = Date.now();
        if (now < this.pausedUntil) {
            const wait = this.pausedUntil - now;
            this.logger.warn(`Queue en pausa por fallos consecutivos. Reintentando en ${Math.round(wait / 1000)}s.`);
            await this.delay(wait);
        }

        this.resetDailyIfNeeded();

        // Tope diario: descarta el resto del día (el cron los reevaluará mañana).
        if (this.sentToday >= this.DAILY_CAP) {
            this.logger.warn(`Tope diario (${this.DAILY_CAP}) alcanzado. Se descartan ${this.queue.length} mensajes pendientes hasta mañana.`);
            const rest = this.queue.splice(0);
            for (const m of rest) await m.onResult(false, `Tope diario de envíos (${this.DAILY_CAP}) alcanzado`);
            this.isProcessing = false;
            return;
        }

        const message = this.queue.shift()!;

        // Pausa entre mensajes; cada cierto número, un "descanso" más largo (más humano).
        let delaySec = this.getRandomInt(this.MIN_DELAY_S, this.MAX_DELAY_S);
        this.processedSinceBreak++;
        if (this.processedSinceBreak >= this.BREAK_EVERY) {
            this.processedSinceBreak = 0;
            delaySec += this.getRandomInt(60, 180);
            this.logger.log(`Descanso largo antes del próximo envío (${delaySec}s).`);
        }
        this.logger.log(`Esperando ${delaySec}s antes de enviar a ${message.phone}...`);
        await this.delay(delaySec * 1000);

        try {
            // No enviar a números que no están en WhatsApp (protege la reputación).
            const exists = await this.whatsapp.numberExists(message.phone);
            if (!exists) {
                await message.onResult(false, 'El número no está registrado en WhatsApp');
                this.logger.warn(`${message.phone} no está en WhatsApp. Omitido.`);
                this.processQueue();
                return;
            }

            const success = await this.whatsapp.sendText(message.phone, message.text);
            if (success) {
                this.sentToday++;
                this.consecutiveFailures = 0;
            } else {
                this.consecutiveFailures++;
            }
            await message.onResult(success, success ? undefined : 'Evolution API rechazó el envío');
            this.logger.log(`Notification ${success ? 'sent' : 'failed'} for ${message.phone}. Hoy: ${this.sentToday}/${this.DAILY_CAP}. Restantes: ${this.queue.length}`);
        } catch (error) {
            this.consecutiveFailures++;
            await message.onResult(false, error instanceof Error ? error.message : String(error));
            this.logger.error(`Failed to send notification to ${message.phone}:`, error);
        }

        // Si acumulamos demasiados fallos seguidos, activamos el cortacircuitos.
        if (this.consecutiveFailures >= this.MAX_CONSEC_FAILURES) {
            this.pausedUntil = Date.now() + this.PAUSE_MS;
            this.consecutiveFailures = 0;
            this.logger.error(`⚠️ ${this.MAX_CONSEC_FAILURES} fallos seguidos: pausando envíos ${this.PAUSE_MS / 60000} min (¿instance desconectado o baneado?).`);
        }

        this.processQueue();
    }

    private delay(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    private getRandomInt(min: number, max: number): number {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    getQueueSize(): number {
        return this.queue.length;
    }
}
