import { roundMoney } from '../common/money';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from './notification-queue.service';
import { AdminChannelService } from './admin-channel.service';
import { toLocalEcuadorPhone } from '../receipts/phone-resolution.service';
import { normalize } from '../receipts/dependent-mention';
import {
    ecuadorYMD, checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, computeFineBase,
} from './fine-utils';

const roundCents = roundMoney;

// Comandos de admin por WhatsApp: Nixon (el humano, no el login del panel -- ese no
// tiene teléfono, ver ADMIN_USERNAME en auth.service.ts) le escribe directo al número
// de SOMA y recibe una respuesta calculada en vivo. Reusa el mismo "buzón" que ya
// recibe TODO texto suelto de WhatsApp (ver ReceiptsTextWebhookService.ingest, que
// llama tryHandle() antes de intentar correlacionar el texto con un comprobante) --
// cero cambios al workflow de n8n, que ya reenvía cualquier texto no reconocido a
// /webhooks/whatsapp-text sin importar el remitente.
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

type CommandHandler = (this: AdminCommandsService) => Promise<string>;

@Injectable()
export class AdminCommandsService {
    private readonly logger = new Logger(AdminCommandsService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly queue: NotificationQueueService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    // Mapa de comandos -> generador del texto de respuesta. Agregar uno nuevo es sumar
    // una entrada acá; tryHandle() ya se encarga del resto (auth por teléfono, envío,
    // log). "pendientes" es a propósito el único por ahora (match exacto, sin sinónimos).
    private readonly commands: Record<string, CommandHandler> = {
        pendientes: this.buildPendingReport,
    };

    /**
     * Escrito en el canal de administración (`chatJid` = su grupo de WhatsApp), la respuesta
     * sale en el canal; en cualquier otro chat, por privado a quien lo escribió, como siempre.
     * Nunca se responde dentro del chat de un grupo de ahorro: lo verían los socios.
     */
    async tryHandle(rawPhone: string, rawText: string, chatJid?: string | null): Promise<boolean> {
        const adminPhone = process.env.ADMIN_WHATSAPP_PHONE;
        if (!adminPhone) return false; // sin configurar -- ningún comando responde, a propósito

        const phone = toLocalEcuadorPhone(rawPhone);
        if (phone !== toLocalEcuadorPhone(adminPhone)) return false; // no es Nixon, sigue el flujo normal

        const key = normalize(rawText).trim();
        const handler = this.commands[key];
        if (!handler) return false; // no matchea ningún comando conocido

        const inChannel = !!chatJid && !!this.adminChannel && await this.adminChannel.isChannelChat(chatJid);
        const replyTo = inChannel && chatJid ? chatJid : rawPhone;

        try {
            const message = await handler.call(this);
            await this.send(replyTo, message);
        } catch (err) {
            this.logger.error(`Comando de admin "${key}" falló`, err as Error);
            await this.send(replyTo, 'Ocurrió un error armando esa información. Revisa el panel o intenta de nuevo en un momento.');
        }
        return true;
    }

    private async send(phone: string, message: string): Promise<void> {
        const logRes = await this.db.query(
            `INSERT INTO notification_logs (phone, category, subtype, message, status)
             VALUES ($1, 'custom', 'admin_command_pendientes', $2, 'queued') RETURNING id`,
            [phone, message],
        );
        const logId = logRes.rows[0].id;

        void this.queue.enqueue(phone, message, async (success, error) => {
            await this.db.query(
                `UPDATE notification_logs SET status = $1, error = $2, sent_at = NOW() WHERE id = $3`,
                [success ? 'sent' : 'failed', error || null, logId],
            );
        }, { priority: 'high' , logIds: [logId]});
    }

    // "Pendientes": todo lo que se debe HASTA el período actual (mes calendario en hora de
    // Ecuador) -- lo de este mes y lo atrasado de meses anteriores --, cruzando todos los
    // grupos, con la multa viva ya sumada. Antes solo contaba el mes actual: a un socio con
    // octubre y noviembre sin pagar le mostraba solo lo de diciembre (caso real del
    // 2026-12-07: $100 en vez de $306.38). Mismo
    // criterio (checkOverdue/calculateFineFromDays/interest_waived) que usa el resto del
    // sistema (charges.service.ts, allocation.service.ts) para no reportar un número
    // distinto al que el admin ya ve en el panel.
    private async buildPendingReport(): Promise<string> {
        const now = new Date();
        const ec = ecuadorYMD(now);
        const periodKey = `${ec.y}-${String(ec.m + 1).padStart(2, '0')}`;

        const res = await this.db.query(
            `SELECT c.rules_config, c.user_id, c.type, c.status, c.amount, c.paid_amount, c.fine_amount, c.due_date, c.interest_waived, l.amount AS loan_amount, l.interest_rate AS loan_interest_rate,
                    u.first_name, u.second_name, g.id AS group_id, g.name AS group_name, g.modules_config,
                    gm.status AS member_status
             FROM charges c
             JOIN users u ON u.id = c.user_id
             JOIN savings_groups g ON g.id = c.group_id
             LEFT JOIN group_members gm ON gm.group_id = c.group_id AND gm.user_id = c.user_id
             LEFT JOIN loans l ON l.id = c.loan_id
             WHERE c.period <= $1 AND c.status IN ('pending', 'partial')
             ORDER BY g.name, u.first_name`,
            [periodKey],
        );

        type Member = { name: string; owed: number; suspended: boolean };
        const byGroup = new Map<string, { groupName: string; members: Map<string, Member> }>();

        for (const row of res.rows) {
            const remainingBase = roundCents(Number(row.amount) - (Number(row.paid_amount || 0) - Number(row.fine_amount || 0)));
            let fine = 0;
            if (!row.interest_waived && checkOverdue({ type: row.type, status: row.status, due_date: row.due_date,interest_waived:row.interest_waived }, now)) {
                const days = calculateDaysOverdue(new Date(row.due_date), now);
                const fineConfig = getFineConfig(row.type, row.rules_config ?? row.modules_config ?? {});
                const fineBase = computeFineBase(row, row.loan_amount == null ? null : { amount: row.loan_amount, interest_rate: row.loan_interest_rate });
                fine = Math.max(0, roundCents(calculateFineFromDays(fineBase, days, fineConfig) - Number(row.fine_amount || 0)));
            }
            const owed = roundCents(remainingBase + fine);
            if (owed <= 0) continue;

            const group = byGroup.get(row.group_id) || { groupName: row.group_name, members: new Map<string, Member>() };
            const name = `${row.first_name} ${row.second_name || ''}`.replace(/\s+/g, ' ').trim();
            const member = group.members.get(row.user_id) || { name, owed: 0, suspended: row.member_status === 'suspended' };
            member.owed = roundCents(member.owed + owed);
            group.members.set(row.user_id, member);
            byGroup.set(row.group_id, group);
        }

        const monthLabel = `${MESES[ec.m]} ${ec.y}`;
        if (byGroup.size === 0) {
            return `📋 Pendientes hasta ${monthLabel}:\n\n¡Nadie tiene valores pendientes! 🎉`;
        }

        let grandTotal = 0;
        let grandCount = 0;
        const sections: string[] = [];
        for (const group of byGroup.values()) {
            const lines = [...group.members.values()]
                .sort((a, b) => b.owed - a.owed)
                .map(m => `• ${m.name}${m.suspended ? ' (suspendido)' : ''} — $${m.owed.toFixed(2)}`);
            const groupTotal = [...group.members.values()].reduce((s, m) => s + m.owed, 0);
            grandTotal = roundCents(grandTotal + groupTotal);
            grandCount += group.members.size;
            const header = byGroup.size > 1 ? `*${group.groupName}*\n` : '';
            sections.push(`${header}${lines.join('\n')}`);
        }

        return `📋 Pendientes hasta ${monthLabel} (este mes y lo atrasado):\n\n${sections.join('\n\n')}\n\n💰 *Total: $${grandTotal.toFixed(2)} (${grandCount} persona${grandCount === 1 ? '' : 's'})*`;
    }
}
