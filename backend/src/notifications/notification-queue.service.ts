import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { WhatsAppService } from '../whatsapp.service';
import { DatabaseService } from '../database.service';

export interface EnqueueOptions {
    // 'high' salta al frente de la cola en vez de ir al final -- para mensajes que
    // responden a algo que el usuario acaba de hacer (estado de comprobante), que no
    // deberían quedar atrás de un envío masivo de recordatorios ya encolado.
    priority?: 'high' | 'normal';
    // Delay "de tipeo" ya calculado (ej. HumanizationService.getResponse) -- si se
    // pasa, reemplaza el rango aleatorio general de la cola para ESTE mensaje puntual.
    delaySeconds?: number;
}

interface QueuedMessage {
    phone: string;
    text: string;
    onResult: (success: boolean, error?: string) => Promise<void> | void;
    delaySeconds?: number;
    enqueuedAt: number;
    priority: 'high' | 'normal';
    media?: { content: Buffer; mimeType: 'image/jpeg' | 'image/png' | 'application/pdf'; fileName: string };
    shouldSend?: () => Promise<boolean>;
}

// Si un mensaje de alta prioridad tarda más de esto entre que se encola y que
// efectivamente se envía, se loggea para poder ajustar (ver Fase 8F) -- no bloquea ni
// altera el envío, es solo visibilidad.
const HIGH_PRIORITY_LATENCY_WARN_MS = 3 * 60 * 1000;

@Injectable()
export class NotificationQueueService implements OnApplicationBootstrap, OnApplicationShutdown {
    private readonly logger = new Logger(NotificationQueueService.name);
    private queue: QueuedMessage[] = [];
    private isProcessing = false;
    private shuttingDown = false;
    // Promesa del envío+callback actualmente en curso (no de toda la cola) -- en un
    // apagado ordenado solo hace falta esperar a que ESTE termine (segundos), no
    // drenar el resto de la cola (podría tardar minutos); lo que quede sin procesar
    // sigue en 'queued' y se reconcilia solo al reiniciar (ver reconcileStuckMessages).
    private currentSendPromise: Promise<void> | null = null;
    private startupReconciliationTimer: NodeJS.Timeout | null = null;
    private readonly reconciledAtStartup = new Set<string>();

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

    constructor(private whatsapp: WhatsAppService, private db: DatabaseService) { }

    // Caso real en producción: un reinicio del backend a mitad de un envío dejó
    // notification_logs en 'queued' para siempre aunque Evolution API ya había
    // entregado el mensaje (el mensaje SÍ llegó, solo la escritura a la base quedó
    // cortada). Al arrancar, para cada fila atascada se consulta el historial real de
    // WhatsApp: si ya se entregó, se reconcilia sin reenviar; si no, se reencola de
    // verdad -- nunca se asume nada a ciegas.
    async onApplicationBootstrap(): Promise<void> {
        const startedAt = new Date();
        await this.restoreDailyCount().catch((err) => {
            this.logger.error('No se pudo restaurar el contador diario de WhatsApp', err);
        });
        this.reconcileStuckMessages(startedAt).catch((err) => {
            this.logger.error('Fallo al reconciliar notificaciones atascadas al arrancar', err);
        });
        // Incluye avisos creados poco antes de un reinicio, una vez que ya no pueden
        // pertenecer a la cola viva del proceso anterior. Excluye los creados aquí.
        this.startupReconciliationTimer = setTimeout(() => {
            this.reconcileStuckMessages(startedAt).catch((err) =>
                this.logger.error('Fallo al reconciliar avisos recientes tras el arranque', err));
            this.startupReconciliationTimer = null;
        }, 3 * 60 * 1000);
        this.startupReconciliationTimer.unref();
    }

    private async restoreDailyCount(): Promise<void> {
        const today = this.ecuadorDayKey();
        const result = await this.db.query(
            `SELECT COUNT(*)::int AS count FROM notification_logs
             WHERE status = 'sent'
               AND (sent_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Guayaquil')::date = $1::date`,
            [today],
        );
        this.dayKey = today;
        this.sentToday = Number(result.rows[0]?.count) || 0;
    }

    async onApplicationShutdown(signal?: string): Promise<void> {
        this.shuttingDown = true;
        if (this.startupReconciliationTimer) clearTimeout(this.startupReconciliationTimer);
        if (this.currentSendPromise) {
            this.logger.warn(`Apagado ordenado (${signal || 'sin señal'}): esperando a que termine el envío en curso antes de salir...`);
            await this.currentSendPromise;
        }
    }

    private async reconcileStuckMessages(before: Date): Promise<void> {
        const stuck = await this.db.query(
            `SELECT id, phone, message, created_at, closeout_payout_id FROM notification_logs
             WHERE status = 'queued' AND created_at < NOW() - INTERVAL '2 minutes'
               AND created_at < $1`,
            [before],
        );
        if (stuck.rows.length === 0) return;

        this.logger.warn(`${stuck.rows.length} notificación(es) quedaron en 'queued' (probable reinicio a mitad de envío) -- reconciliando contra el historial de WhatsApp.`);

        for (const row of stuck.rows) {
            if (this.reconciledAtStartup.has(row.id)) continue;
            this.reconciledAtStartup.add(row.id);
            const alreadyDelivered = await this.whatsapp.findRecentDeliveredMessage(
                row.phone, row.message, new Date(row.created_at).getTime(),
            );
            if (alreadyDelivered) {
                await this.db.query(
                    `UPDATE notification_logs SET status = 'sent', sent_at = NOW() WHERE id = $1`,
                    [row.id],
                );
                if (row.closeout_payout_id) {
                    await this.db.query(
                        `UPDATE annual_closeout_delivery_attempts SET status = 'sent', completed_at = NOW()
                         WHERE id = (SELECT id FROM annual_closeout_delivery_attempts
                                     WHERE payout_id = $1 ORDER BY created_at DESC LIMIT 1)`,
                        [row.closeout_payout_id],
                    );
                }
                await this.db.query(
                    `UPDATE personal_reminder_deliveries SET status = 'sent', sent_at = COALESCE(sent_at, NOW())
                     WHERE notification_log_id = $1`,
                    [row.id],
                );
                this.logger.log(`Notificación ${row.id} ya se había entregado -- reconciliada sin reenviar.`);
            } else {
                this.logger.log(`Notificación ${row.id} nunca se entregó -- reencolando.`);
                const onResult = async (success: boolean, error?: string) => {
                    try {
                        // $1 no se puede reusar en SET status = $1 y en CASE WHEN $1 = 'sent'
                        // -- Postgres deduce dos tipos distintos para el mismo parámetro
                        // (varchar de la columna vs. text del literal) y tira "inconsistent
                        // types deduced for parameter $1". El booleano `success` va aparte.
                        await this.db.query(
                            `UPDATE notification_logs
                             SET status = $1, error = $2, sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END
                             WHERE id = $3`,
                            [success ? 'sent' : 'failed', error || null, row.id, success],
                        );
                        if (row.closeout_payout_id) {
                            await this.db.query(
                                `UPDATE annual_closeout_delivery_attempts SET status = $1, error = $2, completed_at = NOW()
                                 WHERE id = (SELECT id FROM annual_closeout_delivery_attempts
                                             WHERE payout_id = $3 ORDER BY created_at DESC LIMIT 1)`,
                                [success ? 'sent' : 'failed', error || null, row.closeout_payout_id],
                            );
                        }
                        await this.db.query(
                            `UPDATE personal_reminder_deliveries
                             SET status = $1, sent_at = CASE WHEN $3 THEN COALESCE(sent_at, NOW()) ELSE sent_at END
                             WHERE notification_log_id = $2`,
                            [success ? 'sent' : 'failed', row.id, success],
                        );
                    } catch (err) {
                        this.logger.error(`No se pudo actualizar notification_logs ${row.id} tras reintento`, err as Error);
                    }
                };
                if (row.closeout_payout_id) {
                    const proof = await this.db.query(
                        `SELECT content, mime_type, file_name FROM annual_closeout_payout_proofs WHERE payout_id = $1`,
                        [row.closeout_payout_id],
                    );
                    if (!proof.rows.length) {
                        await onResult(false, 'Comprobante no disponible');
                        continue;
                    }
                    this.enqueueMedia(row.phone, row.message, {
                        content: proof.rows[0].content,
                        mimeType: proof.rows[0].mime_type,
                        fileName: proof.rows[0].file_name,
                    }, onResult, {
                        priority: 'high',
                        shouldSend: async () => {
                            const payout = await this.db.query(
                                `SELECT 1 FROM annual_closeout_payouts WHERE id = $1 AND reversed_at IS NULL`,
                                [row.closeout_payout_id],
                            );
                            return payout.rows.length > 0;
                        },
                    });
                } else {
                    this.enqueue(row.phone, row.message, onResult, { priority: 'high' });
                }
            }
        }
    }

    /**
     * Encola un mensaje. Se procesan de uno en uno con pausas aleatorias, simulación de
     * "escribiendo", validación del número y cortacircuitos, para comportarse como una
     * persona y no como un bot ante los sistemas anti-spam de WhatsApp.
     */
    enqueue(phone: string, text: string, onResult: QueuedMessage['onResult'], options: EnqueueOptions = {}) {
        const message: QueuedMessage = {
            phone,
            text,
            onResult,
            delaySeconds: options.delaySeconds,
            enqueuedAt: Date.now(),
            priority: options.priority || 'normal',
        };
        if (options.priority === 'high') {
            this.queue.unshift(message);
        } else {
            this.queue.push(message);
        }
        this.logger.log(`Notification queued for ${phone} (${message.priority}). Queue size: ${this.queue.length}`);
        if (!this.isProcessing) this.processQueue();
    }

    enqueueMedia(phone: string, text: string, media: NonNullable<QueuedMessage['media']>, onResult: QueuedMessage['onResult'], options: EnqueueOptions & { shouldSend?: () => Promise<boolean> } = {}) {
        const message: QueuedMessage = {
            phone, text, media, onResult, delaySeconds: options.delaySeconds,
            enqueuedAt: Date.now(), priority: options.priority || 'normal', shouldSend: options.shouldSend,
        };
        if (message.priority === 'high') this.queue.unshift(message);
        else this.queue.push(message);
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

        if (message.priority === 'high') {
            const waited = Date.now() - message.enqueuedAt;
            if (waited > HIGH_PRIORITY_LATENCY_WARN_MS) {
                this.logger.warn(`Mensaje de alta prioridad para ${message.phone} tardó ${Math.round(waited / 1000)}s en cola antes de empezar a procesarse (umbral: ${HIGH_PRIORITY_LATENCY_WARN_MS / 1000}s).`);
            }
        }

        // Pausa entre mensajes; cada cierto número, un "descanso" más largo (más humano).
        // Si el mensaje ya trae su propio delay "de tipeo" calculado (Fase 8F, ej.
        // HumanizationService), se usa ese en vez del rango aleatorio general -- sigue
        // siendo humanizado, pero acotado a esta categoría en particular.
        let delaySec = message.delaySeconds ?? this.getRandomInt(this.MIN_DELAY_S, this.MAX_DELAY_S);
        this.processedSinceBreak++;
        if (this.processedSinceBreak >= this.BREAK_EVERY) {
            this.processedSinceBreak = 0;
            delaySec += this.getRandomInt(60, 180);
            this.logger.log(`Descanso largo antes del próximo envío (${delaySec}s).`);
        }
        this.logger.log(`Esperando ${delaySec}s antes de enviar a ${message.phone}...`);
        await this.delay(delaySec * 1000);

        // No arrancar el envío (la parte que hay que proteger de un apagado a mitad de
        // camino) si ya se pidió apagar el proceso -- este mensaje queda en 'queued' tal
        // cual, y se reconcilia solo al reiniciar (ver reconcileStuckMessages). Es
        // preferible eso a arrancar algo que no vamos a poder terminar de registrar.
        if (this.shuttingDown) {
            this.isProcessing = false;
            return;
        }

        this.currentSendPromise = this.sendAndRecord(message);
        await this.currentSendPromise;
        this.currentSendPromise = null;

        this.processQueue();
    }

    // Sección crítica: desde acá hasta que message.onResult() termina de escribir en
    // notification_logs es la ventana que onApplicationShutdown() espera antes de
    // dejar morir el proceso -- si Evolution API ya entregó el mensaje, hay que darle
    // tiempo a esto de anotarlo, si no la fila queda en 'queued' para siempre aunque
    // el mensaje sí haya salido (caso real encontrado en producción).
    private async sendAndRecord(message: QueuedMessage): Promise<void> {
        try {
            if (message.shouldSend && !(await message.shouldSend())) {
                await message.onResult(false, 'Entrega revertida antes del envío');
                return;
            }
            // No enviar a números que no están en WhatsApp (protege la reputación).
            const exists = await this.whatsapp.numberExists(message.phone);
            if (!exists) {
                await message.onResult(false, 'El número no está registrado en WhatsApp');
                this.logger.warn(`${message.phone} no está en WhatsApp. Omitido.`);
                return;
            }

            const success = message.media
                ? await this.whatsapp.sendMedia(message.phone, message.text, message.media)
                : await this.whatsapp.sendText(message.phone, message.text);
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
