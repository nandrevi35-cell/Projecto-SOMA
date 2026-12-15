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

    it('el comprobante ilegible nunca dice que quedó en revisión', () => {
        const { text } = service.getResponse('receipt_processing_failed', { firstName: 'Ana' });
        expect(text).not.toMatch(/revisi[oó]n|revisar[aá]|administraci[oó]n/i);
    });

    it('siempre muestra vigencia y advertencia en recuperación de acceso', () => {
        const { text } = service.getResponse('recovery', { firstName: 'Ana', otp: '123456' });
        expect(text).toContain('*123456*');
        expect(text).toContain('15 minutos');
        expect(text).toContain('No lo compartas');
    });
});
