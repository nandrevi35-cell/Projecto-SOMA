import { Injectable, Logger, Optional } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { fromCents } from '../common/money';
import { formatFullName, greetingNameSql } from '../common/member-name';
import { rowsOf } from '../capital/group-cash';
import { LoanRequestsService } from '../loans/loan-requests.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import { ecuadorToday } from '../notifications/birthday.service';
import { privateMessagesDone } from '../notifications/group-chat.service';
import { greetingFields, loadNoticeRecipients, phoneKey, type NoticeRecipient } from '../messaging/recipients';
import { nextOffer, OFFER_TTL_HOURS, parseOfferAnswer, roundPeriod, type LoanOption, type MemberSuggestion } from './loan-suggestions';
import { LoanSuggestionsService, loanSuggestionsConfig, type GroupRow } from './loan-suggestions.service';
import {
    buildLoanOfferAcceptedMessage,
    buildLoanOfferDeclinedMessage,
    buildLoanOfferFailedMessage,
    buildLoanOfferMessage,
    buildLoanOfferTestAnswerMessage,
    buildLoanOfferTestMessage,
    buildLoanOfferWhichMessage,
    type OfferOptionText,
} from './loan-suggestion-message';

export type OfferStatus = 'asked' | 'accepted' | 'declined' | 'expired' | 'failed';

export interface OfferRow {
    id: string;
    group_id: string;
    user_id: string;
    period: string;
    mode: 'live' | 'test';
    options: OfferOptionText[];
    gap: string;
    status: OfferStatus;
    reply_keys: string[];
    asked_at: Date;
    expires_at: Date;
    closed_at: Date | null;
    chosen_option: number | null;
    loan_request_id: string | null;
    note: string | null;
}

const UNDEFINED_TABLE = '42P01';

/** Opción guardada en la propuesta (dólares), a partir de la del cálculo (centavos). */
export const optionText = (o: LoanOption): OfferOptionText => ({
    amount: fromCents(o.amountCents),
    termMonths: o.termMonths,
    interest: fromCents(o.interestCents),
    monthly: fromCents(o.monthlyCents),
    reachesGoal: o.reachesGoal,
});

const payDayOf = (group: GroupRow): number => {
    const fees = (group.modules_config as { fees?: { paymentDayOfMonth?: unknown } } | null)?.fees;
    const day = Number(fees?.paymentDayOfMonth);
    return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 15;
};

/**
 * Propuestas de préstamo de una en una (docs/sugerencias-de-prestamo.md §6). En cada grupo con
 * el aviso encendido hay a lo sumo UNA pregunta abierta: SOMA le pregunta al primero de la fila
 * (quien más perdería en diciembre, sin préstamo vigente) si le interesa el préstamo que lo lleva
 * al umbral; espera su respuesta (1, 2 o NO) hasta 24 horas y luego pasa al siguiente. Cada socio
 * una vez por ronda (el mes, desde el día siguiente al día de pago); el mes siguiente, propuestas
 * nuevas. Aceptar crea la solicitud de siempre (la administración la aprueba).
 *
 * Reloj REAL de Ecuador (son envíos), nunca TimeService. En prueba la pregunta le llega a la
 * administración, que puede responder para probar: no se crea ninguna solicitud.
 */
@Injectable()
export class LoanOffersService {
    private readonly logger = new Logger(LoanOffersService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly suggestions: LoanSuggestionsService,
        private readonly loanRequests: LoanRequestsService,
        @Optional() private readonly queue?: NotificationQueueService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    // ── La ronda ──────────────────────────────────────────────────────────────────────────

    /** Un paso de la ronda del grupo: cierra lo vencido y, si no hay pregunta abierta, pregunta. */
    async step(group: GroupRow, now: Date): Promise<'asked' | 'waiting' | 'idle'> {
        const config = loanSuggestionsConfig(group.modules_config);
        if (!config.enabled || !this.queue) return 'idle';
        const mode = config.test ? 'test' : 'live';
        await this.closeStale(group.id, now);
        if (await this.openOffer(group.id, mode)) return 'waiting';

        const period = roundPeriod(ecuadorToday(now), Number(group.cycle_year), payDayOf(group));
        if (!period) return 'idle';
        if (!(await privateMessagesDone(this.db, group.id, 'loan-offer:'))) return 'idle';

        const projection = await this.suggestions.project(group, now);
        if (!projection.result) return 'idle';
        const asked = await this.askedThisRound(group.id, period, mode);
        // Si el primero de la fila no tiene teléfono, se lo salta (queda registrado) y sigue.
        for (let tries = 0; tries < 5; tries++) {
            const member = nextOffer(projection.result, asked);
            if (!member) return 'idle';
            const sent = await this.ask(group, member, period, mode, projection.result.thresholdPercent, now);
            if (sent) return 'asked';
            asked.add(member.userId);
        }
        return 'idle';
    }

    private async ask(group: GroupRow, member: MemberSuggestion, period: string, mode: 'live' | 'test', thresholdPercent: number, now: Date): Promise<boolean> {
        const options = member.options.map(optionText);
        const expiresAt = new Date(now.getTime() + OFFER_TTL_HOURS * 3600_000);
        const base = {
            groupName: group.name,
            attributed: fromCents(member.attributedCents),
            goal: fromCents(member.goalCents),
            own: fromCents(member.ownPaidCents + member.ownPendingCents),
            gap: fromCents(member.gapCents),
            thresholdPercent,
            options,
            payoutIfReach: member.payoutIfReach,
            payoutIfNot: member.payoutIfNot,
            expiresAt,
        };
        let messages: Array<{ to: string; key: string; text: string }>;
        if (mode === 'test') {
            const target = await adminTarget(this.adminChannel);
            messages = target ? [{
                to: target,
                // Un chat de WhatsApp (canal de administración) se reconoce por su JID; un teléfono, por su phoneKey.
                key: target.endsWith('@g.us') ? target : phoneKey(target),
                text: buildLoanOfferTestMessage({ memberName: member.fullName, example: buildLoanOfferMessage({ firstName: member.firstName, ...base }) }),
            }] : [];
        } else {
            const readers: NoticeRecipient[] = (await loadNoticeRecipients(this.db, group.id, [member.userId])).get(member.userId) ?? [];
            messages = readers.map((reader) => ({
                to: reader.phone,
                key: reader.phoneKey,
                text: buildLoanOfferMessage({ ...greetingFields(reader), firstName: reader.isSoma ? 'SOMA' : member.firstName, ...base }),
            }));
        }
        const status = messages.length ? 'asked' : 'failed';
        const inserted = await this.db.query(
            `INSERT INTO loan_suggestion_offers (group_id, user_id, period, mode, options, gap, status, reply_keys, asked_at, expires_at, closed_at, note)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             ON CONFLICT DO NOTHING
             RETURNING id`,
            [group.id, member.userId, period, mode, JSON.stringify(options), base.gap.toFixed(2), status,
                messages.map((m) => m.key), now, expiresAt, status === 'asked' ? null : now,
                status === 'asked' ? null : 'Sin teléfono para preguntarle'],
        );
        const offerId = (inserted.rows[0] as { id: string } | undefined)?.id;
        if (!offerId || status !== 'asked') return false;
        for (const [i, message] of messages.entries()) {
            await this.send(group.id, mode === 'live' ? member.userId : null, member.firstName, message.to, message.text,
                `loan-offer:${offerId}${i ? `:${i}` : ''}`, 'loan_offer');
        }
        this.logger.log(`Propuesta de préstamo (${mode}) a ${member.fullName} en ${group.name}`);
        return true;
    }

    /**
     * Cierra las propuestas abiertas que ya se resolvieron solas: el socio pidió un préstamo
     * desde la app (aceptada, con esa solicitud) o se venció el plazo sin respuesta.
     */
    async closeStale(groupId: string, now: Date): Promise<void> {
        await this.db.query(
            `UPDATE loan_suggestion_offers o
                SET status = 'accepted', closed_at = $2, note = 'Pidió desde la app',
                    loan_request_id = (SELECT r.id FROM loan_requests r WHERE r.group_id = o.group_id AND r.user_id = o.user_id
                                        AND r.created_at >= o.asked_at ORDER BY r.created_at LIMIT 1)
              WHERE o.group_id = $1 AND o.status = 'asked' AND o.mode = 'live'
                AND EXISTS (SELECT 1 FROM loan_requests r WHERE r.group_id = o.group_id AND r.user_id = o.user_id AND r.created_at >= o.asked_at)`,
            [groupId, now]);
        await this.db.query(
            `UPDATE loan_suggestion_offers SET status = 'expired', closed_at = $2
              WHERE group_id = $1 AND status = 'asked' AND expires_at <= $2`,
            [groupId, now]);
    }

    private async openOffer(groupId: string, mode: string): Promise<OfferRow | null> {
        const res = await this.db.query(
            `SELECT * FROM loan_suggestion_offers WHERE group_id = $1 AND mode = $2 AND status = 'asked' LIMIT 1`, [groupId, mode]);
        return rowsOf<OfferRow>(res)[0] ?? null;
    }

    private async askedThisRound(groupId: string, period: string, mode: string): Promise<Set<string>> {
        const res = await this.db.query(
            'SELECT user_id FROM loan_suggestion_offers WHERE group_id = $1 AND period = $2 AND mode = $3', [groupId, period, mode]);
        return new Set(rowsOf<{ user_id: string }>(res).map((r) => r.user_id));
    }

    // ── Respuestas ────────────────────────────────────────────────────────────────────────

    /**
     * Respuesta por WhatsApp a una pregunta abierta (1, 2, NO o «sí»), desde el teléfono (o el
     * chat, en prueba) al que se le preguntó. true si era una respuesta y se atendió; false para
     * que el mensaje siga su camino normal (comprobantes, pedidos de préstamo…).
     */
    async tryAnswer(rawPhone: string, text: string, chatJid?: string | null, now = new Date()): Promise<boolean> {
        const keys = [phoneKey(rawPhone), chatJid || ''].filter(Boolean);
        if (!keys.length) return false;
        let res;
        try {
            res = await this.db.query(
                `SELECT o.*, g.name AS group_name, ${greetingNameSql('u')} AS greeting_name, u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name
                   FROM loan_suggestion_offers o
                   JOIN savings_groups g ON g.id = o.group_id
                   JOIN users u ON u.id = o.user_id
                  WHERE o.status = 'asked' AND o.expires_at > $2 AND o.reply_keys && $1::text[]
                  ORDER BY o.asked_at DESC LIMIT 1`,
                [keys, now]);
        } catch (error) {
            // Antes de aplicar la migración la tabla no existe: no hay preguntas abiertas.
            if ((error as { code?: string })?.code === UNDEFINED_TABLE) return false;
            throw error;
        }
        const offer = rowsOf<OfferRow & { group_name: string; greeting_name?: string | null; first_name: string | null; middle_name: string | null; last_name: string | null; second_last_name: string | null }>(res)[0];
        if (!offer) return false;
        const answer = parseOfferAnswer(text, offer.options.length);
        if (!answer) return false;
        const replyTo = chatJid && offer.reply_keys.includes(chatJid) ? chatJid : rawPhone;
        const memberName = formatFullName(offer);
        const firstName = (offer.greeting_name || offer.first_name || '').trim() || 'socio';
        const reply = (body: string, suffix: string) => this.send(offer.group_id, offer.mode === 'live' ? offer.user_id : null, firstName, replyTo, body,
            `loan-offer:${offer.id}:${suffix}`, 'loan_offer_reply');

        if (answer.kind === 'yes') {
            await reply(buildLoanOfferWhichMessage({ options: offer.options }), `which:${Date.now()}`);
            return true;
        }
        const close = async (status: OfferStatus, extra: { chosen?: number | null; requestId?: string | null; note?: string | null } = {}) => {
            const updated = await this.db.query(
                `UPDATE loan_suggestion_offers
                    SET status = $2, closed_at = $3, answer_text = $4, chosen_option = $5, loan_request_id = $6, note = $7
                  WHERE id = $1 AND status = 'asked' RETURNING id`,
                [offer.id, status, now, text.slice(0, 200), extra.chosen ?? null, extra.requestId ?? null, extra.note ?? null]);
            return updated.rows.length > 0;
        };

        if (answer.kind === 'decline') {
            if (!(await close('declined'))) return true;
            await reply(offer.mode === 'test'
                ? buildLoanOfferTestAnswerMessage({ memberName, amount: null, termMonths: null })
                : buildLoanOfferDeclinedMessage({ groupName: offer.group_name }), 'declined');
            return true;
        }

        const option = offer.options[answer.index];
        if (offer.mode === 'test') {
            if (!(await close('accepted', { chosen: answer.index + 1, note: 'Prueba: no se crea la solicitud' }))) return true;
            await reply(buildLoanOfferTestAnswerMessage({ memberName, amount: option.amount, termMonths: option.termMonths }), 'accepted');
            return true;
        }
        // Se marca primero (nadie más la puede responder) y luego se crea la solicitud, con las
        // mismas validaciones que en la app.
        if (!(await close('accepted', { chosen: answer.index + 1 }))) return true;
        try {
            const request = await this.loanRequests.create(offer.user_id, {
                groupId: offer.group_id,
                amount: option.amount,
                termMonths: option.termMonths,
                reason: 'Propuesta de SOMA para llegar al interés mínimo del cierre',
            });
            await this.db.query('UPDATE loan_suggestion_offers SET loan_request_id = $2 WHERE id = $1', [offer.id, request.id]);
            const readers = (await loadNoticeRecipients(this.db, offer.group_id, [offer.user_id])).get(offer.user_id) ?? [];
            const reader = readers.find((r) => r.phoneKey === phoneKey(rawPhone)) ?? readers[0];
            await reply(buildLoanOfferAcceptedMessage({
                ...(reader ? greetingFields(reader) : { firstName, recipientName: null, isSoma: false }),
                firstName, groupName: offer.group_name, amount: option.amount, termMonths: option.termMonths,
            }), 'accepted');
        } catch (error) {
            const reason = error instanceof Error ? error.message : 'algo cambió desde la propuesta';
            await this.db.query(`UPDATE loan_suggestion_offers SET status = 'failed', note = $2 WHERE id = $1`, [offer.id, reason.slice(0, 300)]);
            this.logger.warn(`Propuesta ${offer.id}: no se pudo crear la solicitud (${reason})`);
            await reply(buildLoanOfferFailedMessage({ groupName: offer.group_name, reason }), 'failed');
        }
        return true;
    }

    // ── Lectura para los paneles ──────────────────────────────────────────────────────────

    /** Propuestas de la ronda actual (o de la última) del grupo, la más reciente de cada socio. */
    async roundOffers(group: GroupRow, now: Date): Promise<{ period: string | null; mode: 'live' | 'test'; offers: OfferRow[] }> {
        const config = loanSuggestionsConfig(group.modules_config);
        const mode = config.test ? 'test' : 'live';
        const period = roundPeriod(ecuadorToday(now), Number(group.cycle_year), payDayOf(group));
        if (!period) return { period, mode, offers: [] };
        try {
            await this.closeStale(group.id, now);
            const res = await this.db.query(
                `SELECT * FROM loan_suggestion_offers WHERE group_id = $1 AND period = $2 AND mode = $3 ORDER BY asked_at`,
                [group.id, period, mode]);
            return { period, mode, offers: rowsOf<OfferRow>(res) };
        } catch (error) {
            if ((error as { code?: string })?.code === UNDEFINED_TABLE) return { period, mode, offers: [] };
            throw error;
        }
    }

    /** La pregunta abierta (real, no de prueba) de un socio, si hoy le toca a él. */
    async openOfferFor(groupId: string, userId: string, now = new Date()): Promise<OfferRow | null> {
        try {
            await this.closeStale(groupId, now);
            const res = await this.db.query(
                `SELECT * FROM loan_suggestion_offers
                  WHERE group_id = $1 AND user_id = $2 AND mode = 'live' AND status = 'asked' AND expires_at > $3 LIMIT 1`,
                [groupId, userId, now]);
            return rowsOf<OfferRow>(res)[0] ?? null;
        } catch (error) {
            if ((error as { code?: string })?.code === UNDEFINED_TABLE) return null;
            throw error;
        }
    }

    // notification_logs primero (clave única: nunca se repite), luego la cola durable.
    private async send(groupId: string, userId: string | null, memberName: string, to: string, text: string, key: string, subtype: string): Promise<boolean> {
        if (!this.queue) return false;
        const log = await this.db.query(
            `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
             VALUES ($1, $2, $3, $4, 'custom', $5, $6, 'queued', $7)
             ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
             RETURNING id`,
            [groupId, userId, memberName, to, subtype, text, key]);
        if (!log.rows.length) return false;
        await this.queue.enqueue(to, text, async () => { }, { logIds: [(log.rows[0] as { id: string }).id] });
        return true;
    }
}
