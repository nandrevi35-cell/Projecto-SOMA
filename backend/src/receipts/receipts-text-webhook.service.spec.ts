import type { ReceiptGroupChoiceService } from './receipt-group-choice.service';
import type { ShadowModeService } from './shadow-mode.service';
import { NotFoundException } from '@nestjs/common';
import { ReceiptsTextWebhookService } from './receipts-text-webhook.service';

function makeDb(overrides: Partial<{ existingRows: any[]; linkedRows: any[]; insertRows: any[] }> = {}) {
    const existingRows = overrides.existingRows ?? [];
    const linkedRows = overrides.linkedRows ?? [];
    const insertRows = overrides.insertRows ?? [{ id: 'text-1' }];

    // La query de dedupe y la de "quién ganó la carrera" son textualmente idénticas
    // (mismo SELECT) -- basta con que la de dedupe devuelva `existingRows` la primera
    // vez; ningún test acá ejercita el camino de carrera (insert perdido).
    const query = jest.fn().mockImplementation((sql: string) => {
        if (sql.includes('SELECT id, linked_intake_id FROM whatsapp_text_messages')) {
            return Promise.resolve({ rows: existingRows });
        }
        if (sql.includes('FROM whatsapp_receipt_intakes')) {
            return Promise.resolve({ rows: linkedRows });
        }
        if (sql.includes('INSERT INTO whatsapp_text_messages')) {
            return Promise.resolve({ rows: insertRows });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

function makeGroupChoice(answeredIntakeId: string | null = null) {
    return { tryLinkCommand: jest.fn().mockResolvedValue(false), tryAnswer: jest.fn().mockResolvedValue(answeredIntakeId) } as unknown as ReceiptGroupChoiceService;
}

function makeShadowMode() {
    return { processIntake: jest.fn().mockResolvedValue(undefined) } as unknown as ShadowModeService;
}

function makeAdminCommands(handled = false) {
    return { tryHandle: jest.fn().mockResolvedValue(handled) } as any;
}

function makeReceiptReview(outcome: 'resolve' | 'reject-not-found' | 'reject-other' = 'resolve') {
    let tryApply: jest.Mock;
    if (outcome === 'resolve') {
        tryApply = jest.fn().mockResolvedValue({ applied: true, voucherId: 'voucher-1' });
    } else if (outcome === 'reject-not-found') {
        tryApply = jest.fn().mockRejectedValue(new NotFoundException('ya resuelto'));
    } else {
        tryApply = jest.fn().mockRejectedValue(new Error('boom'));
    }
    return { retryAutoApply: tryApply } as any;
}

const flushMicrotasks = () => new Promise((resolve) => setImmediate(resolve));

function baseDto() {
    return { messageId: 'txt-1', phone: '593999999999', text: 'la de Ismael va incluida' };
}

describe('ReceiptsTextWebhookService', () => {
    it('guarda el mensaje sin vincular nada si no hay ningún comprobante sin resolver cerca en el tiempo', async () => {
        const db = makeDb({ linkedRows: [] });
        const receiptReview = makeReceiptReview();
        const service = new ReceiptsTextWebhookService(db, receiptReview, makeAdminCommands(), makeGroupChoice(), makeShadowMode());

        const result = await service.ingest(baseDto());

        expect(result).toEqual({ textMessageId: 'text-1', deduped: false, linkedIntakeId: null });
        expect(receiptReview.retryAutoApply).not.toHaveBeenCalled();
    });

    it('vincula al comprobante sin resolver más reciente del mismo teléfono y dispara el reintento', async () => {
        const db = makeDb({ linkedRows: [{ id: 'intake-1' }] });
        const receiptReview = makeReceiptReview();
        const service = new ReceiptsTextWebhookService(db, receiptReview, makeAdminCommands(), makeGroupChoice(), makeShadowMode());

        const result = await service.ingest(baseDto());
        await flushMicrotasks();

        expect(result).toEqual({ textMessageId: 'text-1', deduped: false, linkedIntakeId: 'intake-1' });
        expect(receiptReview.retryAutoApply).toHaveBeenCalledWith('intake-1');
    });

    it('no rompe nada si al momento de reintentar el intake ya se había resuelto (NotFoundException se ignora)', async () => {
        const db = makeDb({ linkedRows: [{ id: 'intake-1' }] });
        const receiptReview = makeReceiptReview('reject-not-found');
        const service = new ReceiptsTextWebhookService(db, receiptReview, makeAdminCommands(), makeGroupChoice(), makeShadowMode());

        const result = await service.ingest(baseDto());
        await flushMicrotasks();

        expect(result.linkedIntakeId).toBe('intake-1');
        expect(receiptReview.retryAutoApply).toHaveBeenCalled();
    });

    it('no vuelve a insertar ni a vincular si el message_id ya fue ingerido (dedupe)', async () => {
        const db = makeDb({ existingRows: [{ id: 'text-existing', linked_intake_id: 'intake-viejo' }] });
        const receiptReview = makeReceiptReview();
        const service = new ReceiptsTextWebhookService(db, receiptReview, makeAdminCommands(), makeGroupChoice(), makeShadowMode());

        const result = await service.ingest(baseDto());

        expect(result).toEqual({ textMessageId: 'text-existing', deduped: true, linkedIntakeId: 'intake-viejo' });
        expect(receiptReview.retryAutoApply).not.toHaveBeenCalled();
    });

    it('si es un comando de admin (ej. "Pendientes"), lo registra pero NUNCA intenta correlacionarlo con un comprobante', async () => {
        const db = makeDb({ linkedRows: [{ id: 'intake-1' }] }); // hay un comprobante cerca -- no debe importar
        const receiptReview = makeReceiptReview();
        const adminCommands = makeAdminCommands(true);
        const service = new ReceiptsTextWebhookService(db, receiptReview, adminCommands, makeGroupChoice(), makeShadowMode());

        const result = await service.ingest({ messageId: 'txt-admin', phone: '593968880017', text: 'Pendientes' });

        expect(adminCommands.tryHandle).toHaveBeenCalledWith('593968880017', 'Pendientes', undefined);
        expect(result).toEqual({ textMessageId: 'text-1', deduped: false, linkedIntakeId: null });
        expect(receiptReview.retryAutoApply).not.toHaveBeenCalled(); // nunca se metió a buscar comprobante
    });

    it('un texto en el canal de administración no se guarda ni se cruza con comprobantes', async () => {
        const db: unknown = makeDb({ linkedRows: [{ id: 'intake-1' }] });
        const retryAutoApply = jest.fn();
        const tryAnswer = jest.fn();
        const adminChannel = { isChannelChat: jest.fn((jid?: string | null) => Promise.resolve(jid === '120363000@g.us')) };
        const service = new ReceiptsTextWebhookService(
            db as never, { retryAutoApply } as never, { tryHandle: jest.fn().mockResolvedValue(false) } as never,
            { tryLinkCommand: jest.fn().mockResolvedValue(false), tryAnswer } as never, {} as never, undefined, adminChannel as never);

        const result = await service.ingest({ messageId: 'txt-canal', phone: '593968880017', chatJid: '120363000@g.us', text: 'ya pagó Ana' });

        expect(result).toEqual({ textMessageId: '', deduped: false, linkedIntakeId: null });
        expect(tryAnswer).not.toHaveBeenCalled();
        expect(retryAutoApply).not.toHaveBeenCalled();
    });

    it('una respuesta a «¿Para qué grupo es este pago?» reprocesa ese comprobante entero', async () => {
        const db = makeDb({ linkedRows: [] });
        const receiptReview = makeReceiptReview();
        const processIntake = jest.fn().mockResolvedValue(undefined);
        const shadowMode = { processIntake } as unknown as ShadowModeService;
        const service = new ReceiptsTextWebhookService(db, receiptReview, makeAdminCommands(), makeGroupChoice('intake-viejo'), shadowMode);

        const result = await service.ingest({ ...baseDto(), text: '2' });
        await flushMicrotasks();

        expect(result.linkedIntakeId).toBe('intake-viejo');
        expect(processIntake).toHaveBeenCalledWith('intake-viejo', true);
        expect(receiptReview.retryAutoApply).not.toHaveBeenCalled();
    });

    it('un texto junto a un comprobante de un teléfono en varios grupos lo reprocesa entero', async () => {
        const db = makeDb({ linkedRows: [{ id: 'intake-1', phone_match_count: 2 }] });
        const receiptReview = makeReceiptReview();
        const processIntake = jest.fn().mockResolvedValue(undefined);
        const shadowMode = { processIntake } as unknown as ShadowModeService;
        const service = new ReceiptsTextWebhookService(db, receiptReview, makeAdminCommands(), makeGroupChoice(), shadowMode);

        await service.ingest({ ...baseDto(), text: 'es para el grupo 2027' });
        await flushMicrotasks();

        expect(processIntake).toHaveBeenCalledWith('intake-1', true);
        expect(receiptReview.retryAutoApply).not.toHaveBeenCalled();
    });
});
