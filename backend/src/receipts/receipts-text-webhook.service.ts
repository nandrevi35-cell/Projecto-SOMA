import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { WhatsappTextWebhookDto } from './dto/whatsapp-text-webhook.dto';
import { ReceiptReviewService } from './receipt-review.service';
import { AdminCommandsService } from '../notifications/admin-commands.service';

// Ventana de correlación entre un mensaje de texto suelto y un comprobante del mismo
// teléfono -- cubre tanto "mando la foto y después aclaro" como "aclaro antes y mando
// la foto". 20 minutos es generoso para cómo la gente realmente manda estos mensajes
// (casi siempre seguidos) sin arriesgarse a mezclar con un comprobante de un pago
// distinto y no relacionado del mismo socio más tarde el mismo día.
const CORRELATION_WINDOW_MINUTES = 20;

export interface TextIngestResult {
    textMessageId: string;
    deduped: boolean;
    linkedIntakeId: string | null;
}

@Injectable()
export class ReceiptsTextWebhookService {
    private readonly logger = new Logger(ReceiptsTextWebhookService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly receiptReview: ReceiptReviewService,
        private readonly adminCommands: AdminCommandsService,
    ) { }

    async ingest(dto: WhatsappTextWebhookDto): Promise<TextIngestResult> {
        const existing = await this.db.query(
            'SELECT id, linked_intake_id FROM whatsapp_text_messages WHERE message_id = $1',
            [dto.messageId],
        );
        if (existing.rows.length > 0) {
            this.logger.log(`Mensaje de texto ${dto.messageId} ya ingerido, se ignora (dedupe)`);
            return { textMessageId: existing.rows[0].id, deduped: true, linkedIntakeId: existing.rows[0].linked_intake_id };
        }

        // Comando de admin (ej. "Pendientes" desde el teléfono de Nixon, ver
        // AdminCommandsService) -- se chequea ANTES de la correlación con comprobantes
        // porque no tiene nada que ver con un pago de un socio; si lo maneja, se registra
        // el mensaje igual (para que un reenvío de WhatsApp no dispare el reporte dos
        // veces) y se corta acá, sin entrar a la lógica de abajo.
        if (await this.adminCommands.tryHandle(dto.phone, dto.text)) {
            const inserted = await this.db.query(
                `INSERT INTO whatsapp_text_messages (message_id, phone, text, linked_intake_id)
                 VALUES ($1, $2, $3, NULL)
                 ON CONFLICT (message_id) DO NOTHING
                 RETURNING id`,
                [dto.messageId, dto.phone, dto.text],
            );
            const textMessageId = inserted.rows[0]?.id
                ?? (await this.db.query('SELECT id FROM whatsapp_text_messages WHERE message_id = $1', [dto.messageId])).rows[0].id;
            return { textMessageId, deduped: false, linkedIntakeId: null };
        }

        // Comprobante del mismo teléfono, sin resolver todavía (ni aplicado ni
        // descartado), recibido dentro de la ventana de correlación -- el más cercano
        // en el tiempo si hubiera más de uno.
        const linkedRes = await this.db.query(
            `SELECT id FROM whatsapp_receipt_intakes
             WHERE phone = $1 AND voucher_id IS NULL AND dismissed_at IS NULL
               AND received_at BETWEEN NOW() - ($2 || ' minutes')::interval AND NOW() + ($2 || ' minutes')::interval
             ORDER BY received_at DESC LIMIT 1`,
            [dto.phone, String(CORRELATION_WINDOW_MINUTES)],
        );
        const linkedIntakeId: string | null = linkedRes.rows[0]?.id || null;

        // ON CONFLICT como red de seguridad ante una carrera, mismo patrón que
        // ReceiptsWebhookService.ingest.
        const inserted = await this.db.query(
            `INSERT INTO whatsapp_text_messages (message_id, phone, text, linked_intake_id)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (message_id) DO NOTHING
             RETURNING id`,
            [dto.messageId, dto.phone, dto.text, linkedIntakeId],
        );

        if (inserted.rows.length === 0) {
            const raceWinner = await this.db.query(
                'SELECT id, linked_intake_id FROM whatsapp_text_messages WHERE message_id = $1',
                [dto.messageId],
            );
            return { textMessageId: raceWinner.rows[0].id, deduped: true, linkedIntakeId: raceWinner.rows[0].linked_intake_id };
        }

        const textMessageId = inserted.rows[0].id;
        this.logger.log(
            `Mensaje de texto ingerido: ${dto.messageId} (${dto.phone})` +
            (linkedIntakeId ? ` -> vinculado a intake ${linkedIntakeId}` : ' -> sin comprobante cercano para vincular'),
        );

        if (linkedIntakeId) {
            // Fire-and-forget: si el intake ya se resolvió o se descartó justo entre que
            // lo encontramos y acá, retryAutoApply lanza NotFoundException -- se ignora,
            // no es un error real, solo que ya no hacía falta reintentar.
            this.receiptReview.retryAutoApply(linkedIntakeId).catch((error) => {
                if (error instanceof NotFoundException) {
                    this.logger.log(`Intake ${linkedIntakeId} ya no estaba pendiente al llegar el texto de seguimiento, se ignora.`);
                    return;
                }
                this.logger.error(`Reintento automático tras mensaje de texto falló para intake ${linkedIntakeId}`, error as Error);
            });
        }

        return { textMessageId, deduped: false, linkedIntakeId };
    }
}
