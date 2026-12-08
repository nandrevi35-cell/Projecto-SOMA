import { WhatsAppService } from '../whatsapp.service';
import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { WhatsappTextWebhookDto } from './dto/whatsapp-text-webhook.dto';
import { ReceiptReviewService } from './receipt-review.service';
import { AdminCommandsService } from '../notifications/admin-commands.service';
import { AdminChannelService } from '../notifications/admin-channel.service';
import { LoanOffersService } from '../loan-suggestions/loan-offers.service';
import { ReceiptGroupChoiceService } from './receipt-group-choice.service';
import { ShadowModeService } from './shadow-mode.service';
import { LoanInquiryService } from './loan-inquiry.service';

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
        private readonly groupChoice: ReceiptGroupChoiceService,
        private readonly shadowMode: ShadowModeService,
        private readonly loanInquiry?: LoanInquiryService,
        @Optional() private readonly adminChannel?: AdminChannelService,
        @Optional() private readonly loanOffers?: LoanOffersService,
        @Optional() private readonly whatsapp?: WhatsAppService,
    ) { }

    /** Visto en un texto que SOMA usó o respondió (nunca en un grupo de WhatsApp). */
    private markRead(dto: WhatsappTextWebhookDto): void {
        void this.whatsapp?.markAsRead(dto.chatJid || dto.phone, dto.messageId);
    }

    // chat_jid llega con la migración 1789130000000; hasta aplicarla se guarda sin él.
    private async insertText(dto: WhatsappTextWebhookDto, linkedIntakeId: string | null): Promise<{ rows: Array<{ id: string }> }> {
        if (dto.chatJid) {
            try {
                return await this.db.query(
                    `INSERT INTO whatsapp_text_messages (message_id, phone, text, linked_intake_id, chat_jid)
                     VALUES ($1, $2, $3, $4, $5) ON CONFLICT (message_id) DO NOTHING RETURNING id`,
                    [dto.messageId, dto.phone, dto.text, linkedIntakeId, dto.chatJid],
                );
            } catch (error) {
                if ((error as { code?: string }).code !== '42703') throw error;
            }
        }
        return this.db.query(
            `INSERT INTO whatsapp_text_messages (message_id, phone, text, linked_intake_id)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (message_id) DO NOTHING
             RETURNING id`,
            [dto.messageId, dto.phone, dto.text, linkedIntakeId],
        );
    }

    /** Reprocesa el comprobante entero (vuelve a elegir grupo, socio y cargos). */
    private reprocess(intakeId: string): void {
        this.shadowMode.processIntake(intakeId, true).catch((error) =>
            this.logger.error(`No se pudo reprocesar el intake ${intakeId} tras un texto`, error as Error));
    }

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
        const linked = await this.groupChoice.tryLinkCommand(dto.phone, dto.text, dto.chatJid, dto.fromMe === true);
        // Un mensaje del propio número de SOMA nunca es de un socio: si no era un código de
        // grupo, no se guarda ni se cruza con comprobantes.
        if (!linked && dto.fromMe) return { textMessageId: '', deduped: false, linkedIntakeId: null };
        if (linked || await this.adminCommands.tryHandle(dto.phone, dto.text, dto.chatJid)) {
            const inserted = await this.insertText(dto, null);
            const textMessageId = inserted.rows[0]?.id
                ?? (await this.db.query('SELECT id FROM whatsapp_text_messages WHERE message_id = $1', [dto.messageId])).rows[0].id;
            return { textMessageId, deduped: false, linkedIntakeId: null };
        }

        // Respuesta (1, 2 o NO) a una propuesta de préstamo abierta (docs/sugerencias-de-prestamo.md
        // §6). Va antes del canal de administración: en prueba, la pregunta le llega a ese chat.
        const offerAnswered = await (this.loanOffers?.tryAnswer(dto.phone, dto.text, dto.chatJid) ?? Promise.resolve(false))
            .catch((error: unknown) => {
                this.logger.error(`Respuesta a propuesta de préstamo: ${error instanceof Error ? error.message : String(error)}`);
                return false;
            });
        if (offerAnswered) {
            this.markRead(dto);
            const inserted = await this.insertText(dto, null);
            const textMessageId = inserted.rows[0]?.id
                ?? (await this.db.query('SELECT id FROM whatsapp_text_messages WHERE message_id = $1', [dto.messageId])).rows[0].id;
            return { textMessageId, deduped: false, linkedIntakeId: null };
        }

        // El canal de administración (docs/canal-de-administracion.md) no es un chat de socios:
        // lo que se escriba ahí no es una pista de pago ni un pedido de préstamo.
        if (await this.adminChannel?.isChannelChat(dto.chatJid)) return { textMessageId: '', deduped: false, linkedIntakeId: null };

        // Respuesta a «¿Para qué grupo es este pago?» (puede llegar horas después, fuera de la
        // ventana de correlación): reprocesa ese comprobante con el grupo elegido.
        const answeredIntakeId = await this.groupChoice.tryAnswer(dto.phone, dto.text);

        // Comprobante del mismo teléfono, sin resolver todavía (ni aplicado ni
        // descartado), recibido dentro de la ventana de correlación -- el más cercano
        // en el tiempo si hubiera más de uno.
        const linkedRes = answeredIntakeId ? null : await this.db.query(
            `SELECT i.id, d.phone_match_count FROM whatsapp_receipt_intakes i
             LEFT JOIN shadow_voucher_decisions d ON d.intake_id = i.id
             WHERE i.phone = $1 AND i.voucher_id IS NULL AND i.dismissed_at IS NULL
               AND i.received_at BETWEEN NOW() - ($2 || ' minutes')::interval AND NOW() + ($2 || ' minutes')::interval
             ORDER BY i.received_at DESC LIMIT 1`,
            [dto.phone, String(CORRELATION_WINDOW_MINUTES)],
        );
        const linkedRow = linkedRes?.rows[0] as { id: string; phone_match_count?: number | null } | undefined;
        const linkedIntakeId: string | null = answeredIntakeId ?? linkedRow?.id ?? null;
        // Un comprobante cuyo teléfono está en varios grupos no tiene socio todavía: el texto
        // puede decir a qué grupo va, así que se reprocesa entero en vez de solo reintentar.
        const needsFullReprocess = !!answeredIntakeId || Number(linkedRow?.phone_match_count ?? 0) > 1;

        // ON CONFLICT como red de seguridad ante una carrera, mismo patrón que
        // ReceiptsWebhookService.ingest.
        const inserted = await this.insertText(dto, linkedIntakeId);

        if (inserted.rows.length === 0) {
            const raceWinner = await this.db.query(
                'SELECT id, linked_intake_id FROM whatsapp_text_messages WHERE message_id = $1',
                [dto.messageId],
            );
            return { textMessageId: raceWinner.rows[0].id, deduped: true, linkedIntakeId: raceWinner.rows[0].linked_intake_id };
        }

        const textMessageId = inserted.rows[0].id;

        // «Quiero un préstamo» (por privado o en un grupo de WhatsApp), sin comprobante cerca:
        // se le responde por privado con el enlace y el video para pedirlo en SOMA
        // (LoanInquiryService). En segundo plano: la respuesta a n8n no espera, y un fallo
        // nunca frena la ingesta.
        if (!linkedIntakeId) {
            void this.loanInquiry?.handle({ phone: dto.phone, text: dto.text, textMessageId, chatJid: dto.chatJid ?? null })
                .then((outcome) => { if (outcome === 'replied' || outcome === 'already_pending') this.markRead(dto); });
        } else {
            // Respuesta a «¿Para qué grupo?» o pista de un comprobante: SOMA la usó.
            this.markRead(dto);
        }
        this.logger.log(
            `Mensaje de texto ingerido: ${dto.messageId} (${dto.phone})` +
            (linkedIntakeId ? ` -> vinculado a intake ${linkedIntakeId}` : ' -> sin comprobante cercano para vincular'),
        );

        if (linkedIntakeId && needsFullReprocess) {
            this.reprocess(linkedIntakeId);
        } else if (linkedIntakeId) {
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
