import { detectExtraSavingsIntent } from './extra-savings-intent';

describe('detectExtraSavingsIntent', () => {
    it.each([
        'ahorro extra',
        'Este es mi AHORRO EXTRA',
        'Depósito de ahorro extra, gracias',
        'para mi ahorro extra de marzo',
        'ahorro adicional',
        'deposito extra',
    ])('reconoce un pedido explícito: %s', (text) => {
        expect(detectExtraSavingsIntent(text)).toBe('extra_savings');
    });

    it.each([
        '',
        'pago de la cuota',
        'ahorro',
        'mi ahorro de marzo',
        'extra',
        'te mando lo de la actividad',
    ])('no adivina sin pedido explícito: %s', (text) => {
        expect(detectExtraSavingsIntent(text)).toBe('none');
    });

    it.each([
        'la cuota y el resto ahorro extra',
        'pago el préstamo y $50 de ahorro extra',
        'ahorro extra y la multa',
        'agasajo + ahorro extra',
    ])('un mensaje mixto va a revisión: %s', (text) => {
        expect(detectExtraSavingsIntent(text)).toBe('mixed');
    });

    it('acepta null', () => {
        expect(detectExtraSavingsIntent(null)).toBe('none');
    });
});
