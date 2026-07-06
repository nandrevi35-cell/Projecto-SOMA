import { Injectable, Logger, PayloadTooLargeException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { DatabaseService } from '../database.service';
import { WhatsappReceiptWebhookDto } from './dto/whatsapp-receipt-webhook.dto';
import { ShadowModeService } from './shadow-mode.service';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB — una foto de comprobante nunca debería pesar más que esto

const MIME_EXTENSIONS: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
};

export interface IngestResult {
    intakeId: string;
    deduped: boolean;
}

@Injectable()
export class ReceiptsWebhookService {
    private readonly logger = new Logger(ReceiptsWebhookService.name);
    private readonly storagePath = process.env.RECEIPTS_STORAGE_PATH || '/app/storage/receipts';

    constructor(
        private readonly db: DatabaseService,
        private readonly shadowMode: ShadowModeService,
    ) { }

    async ingest(dto: WhatsappReceiptWebhookDto): Promise<IngestResult> {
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

        const extension = MIME_EXTENSIONS[dto.mimetype.toLowerCase()] || 'bin';
        const datePrefix = new Date().toISOString().slice(0, 10); // subcarpeta por día, evita un directorio plano gigante
        const dir = join(this.storagePath, datePrefix);
        await mkdir(dir, { recursive: true });

        const fileName = `${randomUUID()}.${extension}`;
        const imagePath = join(dir, fileName);
        await writeFile(imagePath, buffer);

        // ON CONFLICT como red de seguridad ante una carrera (dos requests concurrentes
        // para el mismo messageId que pasaron el chequeo de arriba al mismo tiempo).
        const inserted = await this.db.query(
            `INSERT INTO whatsapp_receipt_intakes (message_id, phone, caption, image_path, mimetype)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (message_id) DO NOTHING
             RETURNING id`,
            [dto.messageId, dto.phone, dto.caption || null, imagePath, dto.mimetype],
        );

        if (inserted.rows.length === 0) {
            // Perdimos la carrera contra otra request concurrente: la fila ya existe.
            const raceWinner = await this.db.query(
                'SELECT id FROM whatsapp_receipt_intakes WHERE message_id = $1',
                [dto.messageId],
            );
            return { intakeId: raceWinner.rows[0].id, deduped: true };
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
}
