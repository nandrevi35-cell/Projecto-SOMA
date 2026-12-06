import { isLoanRequestMessage } from './loan-request-intent';

describe('¿el mensaje pide un préstamo?', () => {
    it.each([
        'Quiero un préstamo',
        'Buenas tardes, necesito un préstamo de 200',
        'Hola quisiera pedir un prestamo por favor',
        'me pueden prestar 100 dólares?',
        'Me prestan 50 hasta fin de mes',
        'Préstenme por favor',
        'cómo pido un préstamo?',
        'Donde puedo solicitar un préstamo',
        '¿Hay préstamos este mes?',
        'Préstamo',
        'Ocupo un prestamito',
        'Buenas, se puede sacar un préstamo?',
        'Quiero solicitar un préstamo de $300 a 3 meses',
    ])('sí: %s', (text) => {
        expect(isLoanRequestMessage(text)).toBe(true);
    });

    it.each([
        'Pago del préstamo',
        'Le mando el comprobante de la cuota del préstamo',
        'Ya pagué mi préstamo',
        'Abono al préstamo de mi mamá',
        'Esta transferencia es para el préstamo',
        'Cuánto debo del préstamo?',
        'El interés del préstamo',
        'Quiero pagar todo el préstamo',
        'Buenos días, envío mi pago',
        'Hola',
        'La cuota y el resto ahorro extra',
        '',
        'Gracias por el préstamo, ya me llegó',
    ])('no: %s', (text) => {
        expect(isLoanRequestMessage(text)).toBe(false);
    });

    it('ignora textos larguísimos', () => {
        expect(isLoanRequestMessage(`quiero un préstamo ${'x '.repeat(300)}`)).toBe(false);
    });
});
