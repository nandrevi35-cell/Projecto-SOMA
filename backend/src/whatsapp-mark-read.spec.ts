import { WhatsAppService } from './whatsapp.service';
import { WhatsappVerificationController } from './auth/whatsapp-verification.controller';
import type { AuthService } from './auth/auth.service';

// «Visto» en los mensajes que SOMA procesa y responde (decisión del 2026-12-07: solo esos;
// el resto queda sin leer en el teléfono de SOMA para que lo atienda la administración).
describe('visto en los mensajes que SOMA responde', () => {
    const realFetch = global.fetch;
    let fetchMock: jest.Mock;
    beforeEach(() => {
        fetchMock = jest.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
        global.fetch = fetchMock;
    });
    afterEach(() => { global.fetch = realFetch; });
    const body = (call: number) => JSON.parse(String((fetchMock.mock.calls[call] as [string, { body: string }])[1].body)) as unknown;
    const url = (call: number) => String((fetchMock.mock.calls[call] as [string])[0]);

    // Evolution: los mensajes de un contacto con «@lid» se encuentran por key.remoteJidAlt (el número).
    const records = (rows: Array<{ id: string; remoteJid: string; fromMe: boolean }>) => ({
        ok: true, json: () => Promise.resolve({ messages: { records: rows.map(({ id, remoteJid, fromMe }) => ({ key: { id, remoteJid, fromMe } })) } }),
    });

    it('abre el chat: marca como leído todo lo que el contacto mandó, también bajo su @lid', async () => {
        fetchMock
            .mockResolvedValueOnce(records([{ id: 'OUT1', remoteJid: '593991234567@s.whatsapp.net', fromMe: true }]))
            .mockResolvedValueOnce(records([
                { id: 'OLD', remoteJid: '173641568391207@lid', fromMe: false }, // de hace semanas, nunca abierto
                { id: 'NEW', remoteJid: '173641568391207@lid', fromMe: false },
            ]))
            .mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
        const whatsapp = new WhatsAppService();
        expect(await whatsapp.markChatRead('0991234567')).toBe(2);
        expect(body(0)).toEqual({ where: { key: { remoteJid: '593991234567@s.whatsapp.net' } }, page: 1, offset: 50 });
        expect(body(1)).toEqual({ where: { key: { remoteJidAlt: '593991234567@s.whatsapp.net' } }, page: 1, offset: 50 });
        expect(url(2)).toMatch(/\/chat\/markMessageAsRead\/SOMA$/);
        expect(body(2)).toEqual({ readMessages: [
            { remoteJid: '173641568391207@lid', fromMe: false, id: 'OLD' },
            { remoteJid: '173641568391207@lid', fromMe: false, id: 'NEW' },
        ] });
    });

    it('antes de enviar un mensaje, SOMA abre el chat (visto) y recién ahí escribe', async () => {
        fetchMock
            .mockResolvedValueOnce(records([]))
            .mockResolvedValueOnce(records([{ id: 'M1', remoteJid: '173641568391207@lid', fromMe: false }]))
            .mockResolvedValue({ ok: true, json: () => Promise.resolve({ key: { id: 'SENT' } }) });
        const result = await new WhatsAppService().sendTextWithResult('0991234567', 'Hola');
        expect(result).toMatchObject({ success: true, id: 'SENT' });
        const paths = fetchMock.mock.calls.map((_, i) => url(i).replace(/^.*\/\/[^/]+\//, ''));
        expect(paths).toEqual(['chat/findMessages/SOMA', 'chat/findMessages/SOMA', 'chat/markMessageAsRead/SOMA', 'message/sendText/SOMA']);
    });

    it('no lo intenta en un grupo de WhatsApp ni sin id; si Evolution falla, no rompe nada', async () => {
        const whatsapp = new WhatsAppService();
        expect(await whatsapp.markAsRead('120363000000000000@g.us', 'X')).toBe(false);
        expect(await whatsapp.markChatRead('120363000000000000@g.us')).toBe(0);
        expect(await whatsapp.markAsRead('593991234567@s.whatsapp.net', '')).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
        fetchMock.mockRejectedValueOnce(new Error('caído'));
        await expect(whatsapp.markAsRead('593991234567@s.whatsapp.net', 'X')).resolves.toBe(false);
        // Si abrir el chat falla, el mensaje se envía igual.
        fetchMock.mockReset();
        fetchMock.mockRejectedValueOnce(new Error('caído')).mockResolvedValue({ ok: true, json: () => Promise.resolve({ key: { id: 'S' } }) });
        await expect(whatsapp.sendTextWithResult('0991234567', 'Hola')).resolves.toMatchObject({ success: true });
    });

    it('la verificación del número pone visto al mensaje que responde', async () => {
        process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET = 'secreto-de-prueba';
        const auth = { verifyWhatsappNumber: jest.fn().mockResolvedValue({ text: 'ok', type: 'success' }) } as unknown as AuthService;
        const markAsRead = jest.fn().mockResolvedValue(true);
        const controller = new WhatsappVerificationController(auth, { markAsRead } as unknown as WhatsAppService);
        const reply = await controller.verify({ cedula: '1712345678', phone: '593991234567@s.whatsapp.net', messageId: 'M1', chatJid: '173641568391207@lid' }, 'secreto-de-prueba');
        expect(reply).toEqual({ text: 'ok', type: 'success' });
        expect((auth.verifyWhatsappNumber as jest.Mock).mock.calls[0][0]).toEqual({ cedula: '1712345678', phone: '593991234567@s.whatsapp.net' });
        expect(markAsRead).toHaveBeenCalledWith('173641568391207@lid', 'M1');
    });
});
