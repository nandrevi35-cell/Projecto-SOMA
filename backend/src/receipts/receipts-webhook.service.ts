import { Injectable, Logger, Optional, PayloadTooLargeException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { DatabaseService } from '../database.service';
import { WhatsappReceiptWebhookDto } from './dto/whatsapp-receipt-webhook.dto';
import { ShadowModeService } from './shadow-mode.service';
import { AdminChannelService } from '../notifications/admin-channel.service';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB — una foto de comprobante nunca debería pesar más que esto

const MIME_EXTENSIONS: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
};

interface IntakeIdRow {
    id: string;
}

export interface IngestResult {
    intakeId: string;
    deduped: boolean;
    /** Imagen enviada en el canal de administración: no es un comprobante y no se guarda. */
    ignored?: boolean;
}

@Injectable()
export class ReceiptsWebhookService {
    private readonly logger = new Logger(ReceiptsWebhookService.name);
    private readonly storagePath = process.env.RECEIPTS_STORAGE_PATH || '/app/storage/receipts';

    constructor(
        private readonly db: DatabaseService,
        private readonly shadowMode: ShadowModeService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    async ingest(dto: WhatsappReceiptWebhookDto): Promise<IngestResult> {
        // Una imagen en el canal de administración (docs/canal-de-administracion.md) no es el
        // pago de un socio: no se guarda ni se procesa.
        if (await this.adminChannel?.isChannelChat(dto.chatJid)) {
            this.logger.log(`Imagen ${dto.messageId} en el canal de administración: se ignora`);
            return { intakeId: '', deduped: false, ignored: true };
        }
        // Dedupe primero: si n8n reintenta el mismo mensaje (timeout, retry de webhook),
        // no queremos escribir el archivo de nuevo ni generar una segunda fila.
        const existing = await this.db.query(
            'SELECT id FROM whatsapp_receipt_intakes WHERE message_id = $1',
            [dto.messageId],
        );
        if (existing.rows.length > 0) {
            this.logger.log(`Mensaje ${dto.messageId} ya ingerido, se ignora (dedupe)`);
            return { intakeId: existing.rows[0].id, deduped: true };
        }

        const buffer = Buffer.from(dto.imageBase64, 'base64');
        if (buffer.length > MAX_IMAGE_BYTES) {
            throw new PayloadTooLargeException('La imagen supera el tamaño máximo permitido');
        }

        // La misma foto enviada dos veces desde el mismo teléfono llega con otro message_id:
        // es el mismo comprobante, no se crea una segunda fila (ni un segundo "en revisión").
        const imageSha256 = createHash('sha256').update(buffer).digest('hex');
        const sameImage = await this.findSameImage(dto.phone, imageSha256);
        if (sameImage) {
            this.logger.log(`Mensaje ${dto.messageId}: misma imagen que el intake ${sameImage}, se ignora (dedupe)`);
            return { intakeId: sameImage, deduped: true };
        }

        const extension = MIME_EXTENSIONS[dto.mimetype.toLowerCase()] || 'bin';
        const datePrefix = new Date().toISOString().slice(0, 10); // subcarpeta por día, evita un directorio plano gigante
        const dir = join(this.storagePath, datePrefix);
        await mkdir(dir, { recursive: true });

        const fileName = `${randomUUID()}.${extension}`;
        const imagePath = join(dir, fileName);
        await writeFile(imagePath, buffer);

        // ON CONFLICT como red de seguridad ante una carrera: dos requests concurrentes para el
        // mismo messageId, o la misma foto enviada dos veces (llegan con menos de un segundo de
        // diferencia), que pasaron los chequeos de arriba al mismo tiempo.
        const inserted = await this.insertIntake(dto, imagePath, imageSha256);

        if (inserted.rows.length === 0) {
            // Perdimos la carrera contra otra request concurrente: la fila ya existe.
            await unlink(imagePath).catch(() => undefined);
            const raceWinner = await this.db.query(
                'SELECT id FROM whatsapp_receipt_intakes WHERE message_id = $1',
                [dto.messageId],
            );
            const winnerId = (raceWinner.rows as IntakeIdRow[])[0]?.id ?? (await this.findSameImage(dto.phone, imageSha256));
            return { intakeId: winnerId, deduped: true };
        }

        this.logger.log(`Comprobante ingerido: ${dto.messageId} (${dto.phone}) -> ${imagePath}`);

        const intakeId = inserted.rows[0].id;
        // Modo sombra: corre en segundo plano, no bloquea la respuesta a n8n (OCR puede
        // tardar unos segundos) y una falla acá nunca debe tumbar la ingesta en sí.
        this.shadowMode.processIntake(intakeId).catch((error) => {
            this.logger.error(`Modo sombra falló para intake ${intakeId}: ${error}`);
        });

        return { intakeId, deduped: false };
    }

    // image_sha256 llega con la migración 1788600000000, que se aplica a mano DESPUÉS de
    // desplegar: hasta entonces la columna no existe (42703) y se ingiere como antes, sin
    // dedupe por imagen, para no perder ningún comprobante en ese intervalo.
    private async findSameImage(phone: string, imageSha256: string): Promise<string | null> {
        try {
            const res = await this.db.query(
                'SELECT id FROM whatsapp_receipt_intakes WHERE phone = $1 AND image_sha256 = $2',
                [phone, imageSha256],
            );
            return (res.rows as IntakeIdRow[])[0]?.id ?? null;
        } catch (error) {
            if ((error as { code?: string }).code === '42703') return null;
            throw error;
        }
    }

    private async insertIntake(dto: WhatsappReceiptWebhookDto, imagePath: string, imageSha256: string): Promise<{ rows: IntakeIdRow[] }> {
        if (dto.chatJid) {
            try {
                return await this.db.query(
                    `INSERT INTO whatsapp_receipt_intakes (message_id, phone, caption, image_path, mimetype, image_sha256, chat_jid)
                     VALUES ($1, $2, $3, $4, $5, $6, $7)
                     ON CONFLICT DO NOTHING
                     RETURNING id`,
                    [dto.messageId, dto.phone, dto.caption || null, imagePath, dto.mimetype, imageSha256, dto.chatJid],
                );
            } catch (error) {
                // Columna aún sin migrar: se guarda sin el chat.
                if ((error as { code?: string }).code !== '42703') throw error;
            }
        }
        try {
            return await this.db.query(
                `INSERT INTO whatsapp_receipt_intakes (message_id, phone, caption, image_path, mimetype, image_sha256)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT DO NOTHING
                 RETURNING id`,
                [dto.messageId, dto.phone, dto.caption || null, imagePath, dto.mimetype, imageSha256],
            );
        } catch (error) {
            if ((error as { code?: string }).code !== '42703') throw error;
            return this.db.query(
                `INSERT INTO whatsapp_receipt_intakes (message_id, phone, caption, image_path, mimetype)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT (message_id) DO NOTHING
                 RETURNING id`,
                [dto.messageId, dto.phone, dto.caption || null, imagePath, dto.mimetype],
            );
        }
    }
}
