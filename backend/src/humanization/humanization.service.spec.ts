import { HumanizationService } from './humanization.service';

describe('HumanizationService -- plantillas de estado de comprobante', () => {
    let service: HumanizationService;

    beforeEach(() => {
        service = new HumanizationService();
    });

    it('genera un mensaje de comprobante no procesado sin placeholders sin resolver', () => {
        const { text } = service.getResponse('receipt_processing_failed', { firstName: 'Ana' });

        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/{[a-zA-Z]+}/);
    });

    it('genera un mensaje de escalada a administrador sin placeholders sin resolver', () => {
        const { text } = service.getResponse('receipt_escalated', { firstName: 'Ana' });

        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/{[a-zA-Z]+}/);
    });

    it('siempre muestra vigencia y advertencia en recuperación de acceso', () => {
        const { text } = service.getResponse('recovery', { firstName: 'Ana', otp: '123456' });
        expect(text).toContain('*123456*');
        expect(text).toContain('15 minutos');
        expect(text).toContain('No lo compartas');
    });
});
