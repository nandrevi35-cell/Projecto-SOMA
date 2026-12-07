import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { isLoanRequestMessage } from '../loans/loan-request-intent';
import { buildLoanInquiryReplyMessage } from '../loans/loan-request-message-builder';
import { PhoneResolutionService } from './phone-resolution.service';

export interface InquiryInput {
    phone: string;
    text: string;
    textMessageId: string | null;
    /** remoteJid del chat: termina en @g.us si el mensaje se escribió en un grupo. */
    chatJid?: string | null;
}

export const isGroupChat = (chatJid: string | null | undefined): boolean => String(chatJid ?? '').endsWith('@g.us');

export type LoanInquiryOutcome = 'replied' | 'already_pending' | 'repeated' | 'unknown_sender';

/** No se le vuelve a responder al mismo número antes de este tiempo (sigue registrándose). */
export const LOAN_INQUIRY_REPLY_EVERY_HOURS = 72;

/**
 * Pedidos de préstamo por WhatsApp (docs/solicitudes-de-prestamo.md → «Pedidos por
 * WhatsApp»). Si un socio escribe «quiero un préstamo» al número de SOMA o en un grupo de
 * WhatsApp donde está SOMA, se le responde por privado que
 * se pide desde la página, con los pasos y el enlace al video tutorial; si ya tiene una
 * solicitud en revisión, se le recuerda esa. Cada pedido queda en `loan_whatsapp_inquiries`
 * para el historial del grupo. Números que no son de ningún socio no reciben respuesta.
 */
@Injectable()
export class LoanInquiryService {
    private readonly logger = new Logger(LoanInquiryService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly phones: PhoneResolutionService,
        private readonly queue: NotificationQueueService,
    ) { }

    /** `null` si el texto no pide un préstamo (lo sigue procesando el flujo de comprobantes). */
    async handle(input: InquiryInput): Promise<LoanInquiryOutcome | null> {
        if (!isLoanRequestMessage(input.text)) return null;
        try {
            return await this.respond(input);
        } catch (error) {
            // Sin la migración 1789220000000 (o con cualquier otro fallo) el mensaje sigue su
            // camino normal: esto es una ayuda, nunca debe frenar la ingesta.
            this.logger.error(`No se pudo responder el pedido de préstamo de ${input.phone}`, error as Error);
            return null;
        }
    }

    private async respond(input: InquiryInput): Promise<LoanInquiryOutcome> {
        // Escrito en un grupo de WhatsApp: el socio se busca en el grupo de SOMA vinculado a ese
        // chat (savings_groups.whatsapp_chat_jid). n8n manda como `phone` al participante que
        // escribió (participantAlt/participant), no el chat. La respuesta va por privado: no
        // llena el chat del grupo. Un grupo sin vincular busca al socio en todos sus grupos.
        const chatGroup = isGroupChat(input.chatJid) ? await this.linkedGroup(input.chatJid as string) : null;
        const allMatches = await this.phones.findByPhone(input.phone);
        const matches = chatGroup ? allMatches.filter((match) => match.groupId === chatGroup.id) : allMatches;
        const member = matches[0];
        if (!member) {
            await this.record(input, null, null, 'unknown_sender', null);
            return 'unknown_sender';
        }

        const recent = await this.db.query(
            `SELECT 1 FROM loan_whatsapp_inquiries
             WHERE phone = $1 AND outcome IN ('replied', 'already_pending')
               AND created_at > NOW() - make_interval(hours => $2::int)
             LIMIT 1`,
            [input.phone, LOAN_INQUIRY_REPLY_EVERY_HOURS],
        );
        if (recent.rows.length) {
            await this.record(input, member.userId, member.groupId, 'repeated', null);
            return 'repeated';
        }

        const userIds = [...new Set(matches.map((match) => match.userId))];
        const pendingRes = await this.db.query(
            `SELECT r.amount::float AS amount, r.term_months, g.name AS group_name, r.group_id, r.user_id
             FROM loan_requests r JOIN savings_groups g ON g.id = r.group_id
             WHERE r.user_id = ANY($1::uuid[]) AND r.status = 'pending'
               AND ($2::uuid IS NULL OR r.group_id = $2::uuid)
             ORDER BY r.created_at DESC LIMIT 1`,
            [userIds, chatGroup?.id ?? null],
        );
        const pending = pendingRes.rows[0] as
            { amount: number; term_months: number; group_name: string; group_id: string; user_id: string } | undefined;
        const outcome: LoanInquiryOutcome = pending ? 'already_pending' : 'replied';
        // Los nombres se guardan con mayúsculas inconsistentes: «Ana», no «ana» ni «ANA».
        const first = String(member.firstName || '').trim().split(/\s+/)[0] || '';
        const firstName = first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : 'socio';
        const text = buildLoanInquiryReplyMessage({
            firstName,
            pending: pending ? { amount: pending.amount, termMonths: pending.term_months, groupName: pending.group_name } : null,
            fromGroupChat: chatGroup ? chatGroup.name : null,
        });
        const groupId = pending?.group_id ?? member.groupId;
        const userId = pending?.user_id ?? member.userId;

        // Registro y aviso con clave única por mensaje recibido: un reenvío de n8n no responde dos veces.
        const key = `loan-inquiry:${input.textMessageId ?? `${input.phone}:${Date.now()}`}`;
        const log = await this.db.query(
            `INSERT INTO notification_logs (group_id, user_id, phone, category, subtype, message, status, receipt_key)
             VALUES ($1, $2, $3, 'custom', 'loan_inquiry', $4, 'queued', $5)
             ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
             RETURNING id`,
            [groupId, userId, input.phone, text, key],
        );
        const logId = (log.rows[0] as { id: string } | undefined)?.id ?? null;
        await this.record(input, userId, groupId, outcome, logId);
        if (logId) {
            await this.queue.enqueue(input.phone, text, async () => { }, { priority: 'normal', logIds: [logId] });
        }
        return outcome;
    }

    private async linkedGroup(chatJid: string): Promise<{ id: string; name: string } | null> {
        const res = await this.db.query('SELECT id, name FROM savings_groups WHERE whatsapp_chat_jid = $1 LIMIT 1', [chatJid]);
        return (res.rows[0] as { id: string; name: string } | undefined) ?? null;
    }

    private async record(
        input: { phone: string; textMessageId: string | null },
        userId: string | null,
        groupId: string | null,
        outcome: LoanInquiryOutcome,
        logId: string | null,
    ) {
        await this.db.query(
            `INSERT INTO loan_whatsapp_inquiries (text_message_id, phone, user_id, group_id, outcome, notification_log_id)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [input.textMessageId, input.phone, userId, groupId, outcome, logId],
        );
    }
}
