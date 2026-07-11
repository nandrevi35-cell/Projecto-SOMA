import { parsePaymentTextHints } from './payment-text-hints';

const ismael = { userId: 'ismael', firstName: 'Ismael' };
const kevin = { userId: 'kevin', firstName: 'Kevin' };
const SENDER = 'carolina';

describe('parsePaymentTextHints', () => {
    it('detecta el nombre de un dependiente y el monto explícito en la misma cláusula', () => {
        const hints = parsePaymentTextHints('20.50 de Ismael', SENDER, [ismael]);

        expect(hints).toEqual([{ ownerUserId: 'ismael', chargeTypes: [], amount: 20.5 }]);
    });

    it('detecta auto-referencia del remitente ("mi aporte", "lo mío")', () => {
        const hints = parsePaymentTextHints('mi aporte va aparte', SENDER, [ismael]);

        expect(hints).toEqual([{ ownerUserId: 'carolina', chargeTypes: ['fee'], amount: undefined }]);
    });

    it('detecta el tipo de cargo por sinónimo coloquial (préstamo, gestión, cuota)', () => {
        expect(parsePaymentTextHints('el préstamo es de Ismael', SENDER, [ismael])[0].chargeTypes).toEqual(['loan_payment', 'loan_capital', 'loan_interest']);
        expect(parsePaymentTextHints('la gestión es de Ismael', SENDER, [ismael])[0].chargeTypes).toEqual(['adminFee']);
        expect(parsePaymentTextHints('la cuota es de Ismael', SENDER, [ismael])[0].chargeTypes).toEqual(['fee']);
    });

    it('separa dos cláusulas con montos distintos para dos personas distintas, sin romper los decimales', () => {
        const hints = parsePaymentTextHints('20.50 son míos, 20.50 de Ismael', SENDER, [ismael]);

        expect(hints).toEqual([
            { ownerUserId: 'carolina', chargeTypes: [], amount: 20.5 },
            { ownerUserId: 'ismael', chargeTypes: [], amount: 20.5 },
        ]);
    });

    it('separa cláusulas unidas por " y "', () => {
        const hints = parsePaymentTextHints('el préstamo es de Ismael y mi aporte va aparte', SENDER, [ismael]);

        expect(hints.map((h) => h.ownerUserId)).toEqual(['ismael', 'carolina']);
    });

    it('no genera hint para una cláusula que menciona a más de un dependiente a la vez (ambigua)', () => {
        // "o" no es un separador de cláusulas (a propósito -- "Ismael o Kevin" sigue
        // siendo una sola idea ambigua, distinto de "Ismael y mi aporte" que sí son
        // dos ideas separadas).
        const hints = parsePaymentTextHints('no sé si es de Ismael o de Kevin', SENDER, [ismael, kevin]);

        expect(hints).toEqual([]);
    });

    it('no genera hint para una cláusula sin ninguna señal de dueño', () => {
        const hints = parsePaymentTextHints('gracias por todo', SENDER, [ismael]);

        expect(hints).toEqual([]);
    });

    it('devuelve un arreglo vacío para texto null/undefined/vacío', () => {
        expect(parsePaymentTextHints(null, SENDER, [ismael])).toEqual([]);
        expect(parsePaymentTextHints(undefined, SENDER, [ismael])).toEqual([]);
        expect(parsePaymentTextHints('', SENDER, [ismael])).toEqual([]);
    });

    it('no confunde una palabra suelta "yo" con auto-referencia (evita falsos positivos)', () => {
        const hints = parsePaymentTextHints('yo creo que ya envié todo', SENDER, [ismael]);

        expect(hints).toEqual([]);
    });

    it('ignora tildes y mayúsculas al detectar tipo y auto-referencia', () => {
        const hints = parsePaymentTextHints('EL PRÉSTAMO ES MÍO', SENDER, [ismael]);

        expect(hints).toEqual([{ ownerUserId: 'carolina', chargeTypes: ['loan_payment', 'loan_capital', 'loan_interest'], amount: undefined }]);
    });
});
