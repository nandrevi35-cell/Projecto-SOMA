import { PayloadTooLargeException } from '@nestjs/common';
import { ReceiptsWebhookService } from './receipts-webhook.service';
import { DatabaseService } from '../database.service';
import { ShadowModeService } from './shadow-mode.service';

jest.mock('fs/promises', () => ({
    mkdir: jest.fn().mockResolvedValue(undefined),
    writeFile: jest.fn().mockResolvedValue(undefined),
    unlink: jest.fn().mockResolvedValue(undefined),
}));

const { mkdir, writeFile, unlink } = jest.requireMock('fs/promises');

type Rows = Array<{ id: string }>;
type DbMock = { query: jest.Mock<Promise<{ rows: Rows }>, [string, unknown[]?]> };
type ShadowModeMock = { processIntake: jest.Mock };

function makeDb(overrides: Partial<{ existingRows: Rows; sameImageRows: Rows; insertRows: Rows; noHashColumn: boolean }> = {}): DbMock {
    const existingRows = overrides.existingRows ?? [];
    const sameImageRows = overrides.sameImageRows ?? [];
    const insertRows = overrides.insertRows ?? [{ id: 'intake-1' }];
    const missingColumn = Object.assign(new Error('column "image_sha256" does not exist'), { code: '42703' });

    const query = jest.fn((sql: string): Promise<{ rows: Rows }> => {
        if (overrides.noHashColumn && sql.includes('image_sha256')) return Promise.reject(missingColumn);
        if (sql.includes('WHERE message_id = $1')) return Promise.resolve({ rows: existingRows });
        if (sql.includes('AND image_sha256 = $2')) return Promise.resolve({ rows: sameImageRows });
        if (sql.includes('INSERT INTO whatsapp_receipt_intakes')) return Promise.resolve({ rows: insertRows });
        throw new Error(`Unexpected query: ${sql}`);
    });

    return { query };
}

function makeShadowMode(): ShadowModeMock {
    return { processIntake: jest.fn().mockResolvedValue(undefined) };
}

const makeService = (db: DbMock, shadowMode: ShadowModeMock) =>
    new ReceiptsWebhookService(db as unknown as DatabaseService, shadowMode as unknown as ShadowModeService);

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

    it('una imagen en el canal de administración no se guarda ni se procesa', async () => {
        const db = makeDb();
        const shadowMode = makeShadowMode();
        const adminChannel = { isChannelChat: jest.fn((jid?: string | null) => Promise.resolve(jid === '120363000@g.us')) };
        const service = new ReceiptsWebhookService(db as unknown as DatabaseService, shadowMode as unknown as ShadowModeService, adminChannel as never);

        const result = await service.ingest({ ...baseDto(), chatJid: '120363000@g.us' });

        expect(result).toEqual({ intakeId: '', deduped: false, ignored: true });
        expect(db.query).not.toHaveBeenCalled();
        expect(writeFile).not.toHaveBeenCalled();
        expect(shadowMode.processIntake).not.toHaveBeenCalled();
    });

    it('guarda la imagen, crea la fila de ingesta y dispara el modo sombra en segundo plano', async () => {
        const db = makeDb();
        const shadowMode = makeShadowMode();
        const service = makeService(db, shadowMode);

        const result = await service.ingest(baseDto());

        expect(result).toEqual({ intakeId: 'intake-1', deduped: false });
        expect(mkdir).toHaveBeenCalled();
        expect(writeFile).toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledTimes(3);
        expect(db.query).toHaveBeenLastCalledWith(
            expect.stringContaining('image_sha256'),
            expect.arrayContaining([expect.stringMatching(/^[0-9a-f]{64}$/)]),
        );
        expect(shadowMode.processIntake).toHaveBeenCalledWith('intake-1');
    });

    it('no vuelve a escribir el archivo ni dispara el modo sombra si el message_id ya fue ingerido (dedupe)', async () => {
        const db = makeDb({ existingRows: [{ id: 'intake-existing' }] });
        const shadowMode = makeShadowMode();
        const service = makeService(db, shadowMode);

        const result = await service.ingest(baseDto());

        expect(result).toEqual({ intakeId: 'intake-existing', deduped: true });
        expect(writeFile).not.toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledTimes(1);
        expect(shadowMode.processIntake).not.toHaveBeenCalled();
    });

    it('rechaza una imagen que supera el tamaño máximo permitido', async () => {
        const db = makeDb();
        const shadowMode = makeShadowMode();
        const service = makeService(db, shadowMode);

        const oversized = Buffer.alloc(16 * 1024 * 1024, 1).toString('base64'); // 16MB > límite de 15MB

        await expect(service.ingest(baseDto({ imageBase64: oversized }))).rejects.toThrow(PayloadTooLargeException);
        expect(writeFile).not.toHaveBeenCalled();
        expect(shadowMode.processIntake).not.toHaveBeenCalled();
    });

    it('la misma foto enviada otra vez desde el mismo teléfono no crea otra fila ni otro procesamiento', async () => {
        const db = makeDb({ sameImageRows: [{ id: 'intake-first' }] });
        const shadowMode = makeShadowMode();
        const service = makeService(db, shadowMode);

        const result = await service.ingest({ ...baseDto(), messageId: 'msg-2' });

        expect(result).toEqual({ intakeId: 'intake-first', deduped: true });
        expect(writeFile).not.toHaveBeenCalled();
        expect(shadowMode.processIntake).not.toHaveBeenCalled();
    });

    it('si pierde la carrera contra la otra copia borra su archivo y devuelve la fila ganadora', async () => {
        const db = makeDb({ insertRows: [] });
        let imageLookups = 0;
        db.query.mockImplementation((sql: string) => {
            if (sql.includes('AND image_sha256 = $2')) {
                // Antes del INSERT todavía no existía; después ya la creó la otra request.
                imageLookups += 1;
                return Promise.resolve({ rows: imageLookups > 1 ? [{ id: 'intake-winner' }] : [] });
            }
            return Promise.resolve({ rows: [] });
        });
        const shadowMode = makeShadowMode();
        const service = makeService(db, shadowMode);

        const result = await service.ingest({ ...baseDto(), messageId: 'msg-2' });

        expect(result).toEqual({ intakeId: 'intake-winner', deduped: true });
        expect(unlink).toHaveBeenCalled();
        expect(shadowMode.processIntake).not.toHaveBeenCalled();
    });

    it('sin la migración de image_sha256 ingiere igual que antes (no se pierde ningún comprobante)', async () => {
        const db = makeDb({ noHashColumn: true });
        const shadowMode = makeShadowMode();
        const service = makeService(db, shadowMode);

        const result = await service.ingest(baseDto());

        expect(result).toEqual({ intakeId: 'intake-1', deduped: false });
        expect(db.query).toHaveBeenLastCalledWith(expect.not.stringContaining('image_sha256'), expect.any(Array));
        expect(shadowMode.processIntake).toHaveBeenCalledWith('intake-1');
    });
});
