import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from './notification-queue.service';
import { buildAdminChannelLinkedMessage, buildAdminChannelTestMessage } from '../messaging/message-catalog';
import {
    ADMIN_CHANNEL_KEY,
    adminDestination,
    isGroupJid,
    parseAdminChannel,
    phoneKey,
    withAdminChannel,
    type AdminChannelConfig,
} from './admin-channel';

export interface AdminChannelStatus {
    linked: boolean;
    code: string;
    linkedAt: string | null;
    privateConfigured: boolean;
    lastMessage: { status: string; createdAt: string; subtype: string | null } | null;
}

/**
 * Canal de administración (docs/canal-de-administracion.md). Decide a dónde van los avisos
 * de administración: al grupo de WhatsApp vinculado o, si no hay, al privado del
 * administrador (`ADMIN_WHATSAPP_PHONE`). Lo que le llega al administrador como socio
 * (recordatorios, bienvenida, cumpleaños…) nunca pasa por acá.
 *
 * El vínculo vive en `system_config` (clave `admin_channel`) y se hace escribiendo el código
 * del canal (formato `SOMA-XXXX`, el mismo que deja pasar el filtro de n8n) dentro del grupo,
 * desde el número de SOMA o el del administrador.
 */
@Injectable()
export class AdminChannelService {
    private readonly logger = new Logger(AdminChannelService.name);

    constructor(
        private readonly db: DatabaseService,
        @Optional() private readonly queue?: NotificationQueueService,
    ) { }

    privatePhone(): string | null {
        return (process.env.ADMIN_WHATSAPP_PHONE || '').trim() || null;
    }

    isAdminPhone(phone: string | null | undefined): boolean {
        const admin = phoneKey(this.privatePhone());
        return !!admin && phoneKey(phone) === admin;
    }

    async config(): Promise<AdminChannelConfig> {
        try {
            const res = await this.db.query(`SELECT value FROM system_config WHERE key = $1`, [ADMIN_CHANNEL_KEY]);
            return parseAdminChannel((res.rows[0] as { value?: unknown } | undefined)?.value);
        } catch (error) {
            // Sin canal legible, el aviso igual tiene que salir: por privado.
            this.logger.error('No se pudo leer el canal de administración', error as Error);
            return { jid: null, code: null, linkedAt: null };
        }
    }

    /** Destino de un aviso de administración: el canal o, si no hay, el privado. */
    async destination(): Promise<string | null> {
        return adminDestination(await this.config(), this.privatePhone());
    }

    /** Teléfonos de administradores de un grupo con el del administrador de SOMA cambiado por el canal. */
    async replaceAdminPhone(phones: string[]): Promise<string[]> {
        return withAdminChannel(phones, this.privatePhone(), await this.destination());
    }

    async isChannelChat(chatJid: string | null | undefined): Promise<boolean> {
        if (!isGroupJid(chatJid)) return false;
        const { jid } = await this.config();
        return !!jid && jid === (chatJid || '').trim();
    }

    /** Código del canal; se crea la primera vez, único frente a los códigos de los grupos de ahorro. */
    async ensureCode(): Promise<string> {
        const current = await this.config();
        if (current.code) return current.code;
        const res = await this.db.query(
            `INSERT INTO system_config (key, value, updated_at)
             VALUES ($1, jsonb_build_object('code', new_group_link_code()), NOW())
             ON CONFLICT (key) DO UPDATE
               SET value = system_config.value || jsonb_build_object('code', COALESCE(system_config.value->>'code', new_group_link_code())),
                   updated_at = NOW()
             RETURNING value`,
            [ADMIN_CHANNEL_KEY],
        );
        return parseAdminChannel((res.rows[0] as { value: unknown }).value).code as string;
    }

    async status(): Promise<AdminChannelStatus> {
        const code = await this.ensureCode();
        const config = await this.config();
        let lastMessage: AdminChannelStatus['lastMessage'] = null;
        if (config.jid) {
            const res = await this.db.query(
                `SELECT status, created_at, subtype FROM notification_logs WHERE phone = $1 ORDER BY created_at DESC LIMIT 1`,
                [config.jid],
            );
            const row = res.rows[0] as { status: string; created_at: Date; subtype: string | null } | undefined;
            if (row) lastMessage = { status: row.status, createdAt: new Date(row.created_at).toISOString(), subtype: row.subtype };
        }
        return { linked: !!config.jid, code, linkedAt: config.linkedAt, privateConfigured: !!this.privatePhone(), lastMessage };
    }

    /**
     * Código escrito en un grupo de WhatsApp. Si es el del canal, ese chat pasa a ser el canal
     * (y deja de ser el chat de un grupo de ahorro, si lo era) y se confirma ahí mismo. Devuelve
     * false si el código no es el del canal.
     */
    async tryLink(code: string, chatJid: string): Promise<boolean> {
        if (!isGroupJid(chatJid)) return false;
        const config = await this.config();
        if (!config.code || config.code !== code) return false;
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query('UPDATE savings_groups SET whatsapp_chat_jid = NULL WHERE whatsapp_chat_jid = $1', [chatJid]);
            await client.query(
                `UPDATE system_config SET value = value || jsonb_build_object('jid', $2::text, 'linkedAt', NOW()::text), updated_at = NOW()
                  WHERE key = $1`,
                [ADMIN_CHANNEL_KEY, chatJid],
            );
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        this.logger.log(`Canal de administración vinculado a ${chatJid}`);
        await this.send(chatJid, buildAdminChannelLinkedMessage(), 'admin_channel_linked');
        return true;
    }

    /** Un chat que pasa a ser el de un grupo de ahorro deja de ser el canal. */
    async releaseChat(chatJid: string): Promise<void> {
        if (!(await this.isChannelChat(chatJid))) return;
        await this.unlink();
    }

    async unlink(): Promise<void> {
        await this.db.query(
            `UPDATE system_config SET value = value - 'jid' - 'linkedAt', updated_at = NOW() WHERE key = $1`,
            [ADMIN_CHANNEL_KEY],
        );
        this.logger.log('Canal de administración desvinculado: los avisos vuelven al privado');
    }

    /** Prueba desde el panel: solo con el canal vinculado. */
    async sendTest(): Promise<{ queued: boolean }> {
        const { jid } = await this.config();
        if (!jid) throw new BadRequestException('Primero vincula el canal escribiendo su código en el grupo de WhatsApp.');
        await this.send(jid, buildAdminChannelTestMessage(), 'admin_channel_test');
        return { queued: true };
    }

    private async send(target: string, message: string, subtype: string): Promise<void> {
        const log = await this.db.query(
            `INSERT INTO notification_logs (phone, category, subtype, message, status) VALUES ($1, 'custom', $2, $3, 'queued') RETURNING id`,
            [target, subtype, message],
        );
        await this.queue?.enqueue(target, message, async () => { }, { priority: 'high', logIds: [(log.rows[0] as { id: string }).id] });
    }
}

/**
 * Destino de un aviso de administración para servicios que reciben el canal como opcional
 * (sus pruebas los construyen sin él): sin servicio, el privado de siempre.
 */
export async function adminTarget(channel: AdminChannelService | undefined): Promise<string | null> {
    if (channel) return channel.destination();
    return (process.env.ADMIN_WHATSAPP_PHONE || '').trim() || null;
}
