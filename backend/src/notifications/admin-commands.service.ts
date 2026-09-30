import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from './notification-queue.service';
import { toLocalEcuadorPhone } from '../receipts/phone-resolution.service';
import { normalize } from '../receipts/dependent-mention';
import {
    ecuadorYMD, checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, computeFineBase,
} from './fine-utils';

const roundCents = (n: number): number => Math.round(n * 100) / 100;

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
    ) { }

    // Mapa de comandos -> generador del texto de respuesta. Agregar uno nuevo es sumar
    // una entrada acá; tryHandle() ya se encarga del resto (auth por teléfono, envío,
    // log). "pendientes" es a propósito el único por ahora (match exacto, sin sinónimos).
    private readonly commands: Record<string, CommandHandler> = {
        pendientes: this.buildPendingReport,
    };

    async tryHandle(rawPhone: string, rawText: string): Promise<boolean> {
        const adminPhone = process.env.ADMIN_WHATSAPP_PHONE;
        if (!adminPhone) return false; // sin configurar -- ningún comando responde, a propósito

        const phone = toLocalEcuadorPhone(rawPhone);
        if (phone !== toLocalEcuadorPhone(adminPhone)) return false; // no es Nixon, sigue el flujo normal

        const key = normalize(rawText).trim();
        const handler = this.commands[key];
        if (!handler) return false; // no matchea ningún comando conocido

        try {
            const message = await handler.call(this);
            await this.send(rawPhone, message);
        } catch (err) {
            this.logger.error(`Comando de admin "${key}" falló`, err as Error);
            await this.send(rawPhone, 'Ocurrió un error armando esa información. Revisa el panel o intenta de nuevo en un momento.');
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

        this.queue.enqueue(phone, message, async (success, error) => {
            await this.db.query(
                `UPDATE notification_logs SET status = $1, error = $2, sent_at = NOW() WHERE id = $3`,
                [success ? 'sent' : 'failed', error || null, logId],
            );
        }, { priority: 'high' });
    }

    // "Pendientes": todo lo que quedó sin pagar del PERÍODO ACTUAL (mes calendario en
    // hora de Ecuador), cruzando todos los grupos, con la multa viva ya sumada -- mismo
    // criterio (checkOverdue/calculateFineFromDays/interest_waived) que usa el resto del
    // sistema (charges.service.ts, allocation.service.ts) para no reportar un número
    // distinto al que el admin ya ve en el panel.
    private async buildPendingReport(): Promise<string> {
        const now = new Date();
        const ec = ecuadorYMD(now);
        const periodKey = `${ec.y}-${String(ec.m + 1).padStart(2, '0')}`;

        const res = await this.db.query(
            `SELECT c.rules_config, c.user_id, c.type, c.status, c.amount, c.paid_amount, c.fine_amount, c.due_date, c.interest_waived,
                    u.first_name, u.second_name, g.id AS group_id, g.name AS group_name, g.modules_config
             FROM charges c
             JOIN users u ON u.id = c.user_id
             JOIN savings_groups g ON g.id = c.group_id
             WHERE c.period = $1 AND c.status IN ('pending', 'partial')
             ORDER BY g.name, u.first_name`,
            [periodKey],
        );

        type Member = { name: string; owed: number };
        const byGroup = new Map<string, { groupName: string; members: Map<string, Member> }>();

        for (const row of res.rows) {
            const remainingBase = roundCents(Number(row.amount) - (Number(row.paid_amount || 0) - Number(row.fine_amount || 0)));
            let fine = 0;
            // Simplificación deliberada para este resumen: computeFineBase sin el préstamo
            // asociado cae a remainingBase para loan_payment legado (en vez del interés
            // teórico) -- aceptable acá porque es un total informativo, no el monto exacto
            // a cobrar (ese siempre sale de charges.service.ts al registrar el pago real).
            if (!row.interest_waived && checkOverdue({ type: row.type, status: row.status, due_date: row.due_date }, now)) {
                const days = calculateDaysOverdue(new Date(row.due_date), now);
                const fineConfig = getFineConfig(row.type, row.rules_config ?? row.modules_config ?? {});
                const fineBase = computeFineBase(row, null);
                fine = roundCents(calculateFineFromDays(fineBase, days, fineConfig));
            }
            const owed = roundCents(remainingBase + fine);
            if (owed <= 0) continue;

            const group = byGroup.get(row.group_id) || { groupName: row.group_name, members: new Map<string, Member>() };
            const name = `${row.first_name} ${row.second_name || ''}`.replace(/\s+/g, ' ').trim();
            const member = group.members.get(row.user_id) || { name, owed: 0 };
            member.owed = roundCents(member.owed + owed);
            group.members.set(row.user_id, member);
            byGroup.set(row.group_id, group);
        }

        const monthLabel = `${MESES[ec.m]} ${ec.y}`;
        if (byGroup.size === 0) {
            return `📋 Pendientes de ${monthLabel}:\n\n¡Nadie tiene valores pendientes este mes! 🎉`;
        }

        let grandTotal = 0;
        let grandCount = 0;
        const sections: string[] = [];
        for (const group of byGroup.values()) {
            const lines = [...group.members.values()]
                .sort((a, b) => b.owed - a.owed)
                .map(m => `• ${m.name} — $${m.owed.toFixed(2)}`);
            const groupTotal = [...group.members.values()].reduce((s, m) => s + m.owed, 0);
            grandTotal = roundCents(grandTotal + groupTotal);
            grandCount += group.members.size;
            const header = byGroup.size > 1 ? `*${group.groupName}*\n` : '';
            sections.push(`${header}${lines.join('\n')}`);
        }

        return `📋 Pendientes de ${monthLabel}:\n\n${sections.join('\n\n')}\n\n💰 *Total: $${grandTotal.toFixed(2)} (${grandCount} persona${grandCount === 1 ? '' : 's'})*`;
    }
}
