import { getContextText } from './context-text';

function makeDb(rows: any[]) {
    return { query: jest.fn().mockResolvedValue({ rows }) } as any;
}

describe('getContextText', () => {
    it('junta el caption con los mensajes de texto correlacionados, en orden', async () => {
        const db = makeDb([{ text: 'la de Ismael va incluida' }, { text: 'gracias' }]);

        const result = await getContextText(db, '593999999999', '2026-07-08T04:00:00.000Z', 'esto es de dos personas');

        expect(result).toBe('esto es de dos personas\nla de Ismael va incluida\ngracias');
        expect(db.query).toHaveBeenCalledWith(
            expect.stringContaining('FROM whatsapp_text_messages'),
            ['593999999999', '2026-07-08T04:00:00.000Z', '20'],
        );
    });

    it('funciona sin caption, solo con los mensajes de texto', async () => {
        const db = makeDb([{ text: 'la de Ismael va incluida' }]);

        const result = await getContextText(db, '593999999999', '2026-07-08T04:00:00.000Z', null);

        expect(result).toBe('la de Ismael va incluida');
    });

    it('devuelve solo el caption si no hay mensajes de texto correlacionados', async () => {
        const db = makeDb([]);

        const result = await getContextText(db, '593999999999', '2026-07-08T04:00:00.000Z', 'mi aporte');

        expect(result).toBe('mi aporte');
    });

    it('devuelve vacío si no hay caption ni mensajes de texto', async () => {
        const db = makeDb([]);

        const result = await getContextText(db, '593999999999', '2026-07-08T04:00:00.000Z', undefined);

        expect(result).toBe('');
    });
});
