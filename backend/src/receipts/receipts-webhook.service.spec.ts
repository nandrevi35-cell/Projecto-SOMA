import { PayloadTooLargeException } from '@nestjs/common';
import { ReceiptsWebhookService } from './receipts-webhook.service';

jest.mock('fs/promises', () => ({
    mkdir: jest.fn().mockResolvedValue(undefined),
    writeFile: jest.fn().mockResolvedValue(undefined),
}));

const { mkdir, writeFile } = jest.requireMock('fs/promises');

function makeDb(overrides: Partial<{ existingRows: any[]; insertRows: any[] }> = {}) {
    const existingRows = overrides.existingRows ?? [];
    const insertRows = overrides.insertRows ?? [{ id: 'intake-1' }];

    const query = jest.fn()
        // 1ra llamada: chequeo de dedupe
        .mockResolvedValueOnce({ rows: existingRows })
        // 2da llamada: INSERT ... ON CONFLICT DO NOTHING RETURNING id
        .mockResolvedValueOnce({ rows: insertRows });

    return { query } as any;
}

function makeShadowMode() {
    return { processIntake: jest.fn().mockResolvedValue(undefined) } as any;
}

function baseDto(overrides: Partial<{ imageBase64: string; mimetype: string }> = {}) {
    return {
        messageId: 'msg-1',
        phone: '593999999999',
        caption: 'Comprobante',
        imageBase64: overrides.imageBase64 ?? Buffer.from('fake-image-bytes').toString('base64'),
        mimetype: overrides.mimetype ?? 'image/jpeg',
    };
}

describe('ReceiptsWebhookService', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('guarda la imagen, crea la fila de ingesta y dispara el modo sombra en segundo plano', async () => {
        const db = makeDb();
        const shadowMode = makeShadowMode();
        const service = new ReceiptsWebhookService(db, shadowMode);

        const result = await service.ingest(baseDto());

        expect(result).toEqual({ intakeId: 'intake-1', deduped: false });
        expect(mkdir).toHaveBeenCalled();
        expect(writeFile).toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledTimes(2);
        expect(shadowMode.processIntake).toHaveBeenCalledWith('intake-1');
    });

    it('no vuelve a escribir el archivo ni dispara el modo sombra si el message_id ya fue ingerido (dedupe)', async () => {
        const db = makeDb({ existingRows: [{ id: 'intake-existing' }] });
        const shadowMode = makeShadowMode();
        const service = new ReceiptsWebhookService(db, shadowMode);

        const result = await service.ingest(baseDto());

        expect(result).toEqual({ intakeId: 'intake-existing', deduped: true });
        expect(writeFile).not.toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledTimes(1);
        expect(shadowMode.processIntake).not.toHaveBeenCalled();
    });

    it('rechaza una imagen que supera el tamaño máximo permitido', async () => {
        const db = makeDb();
        const shadowMode = makeShadowMode();
        const service = new ReceiptsWebhookService(db, shadowMode);

        const oversized = Buffer.alloc(16 * 1024 * 1024, 1).toString('base64'); // 16MB > límite de 15MB

        await expect(service.ingest(baseDto({ imageBase64: oversized }))).rejects.toThrow(PayloadTooLargeException);
        expect(writeFile).not.toHaveBeenCalled();
        expect(shadowMode.processIntake).not.toHaveBeenCalled();
    });
});
