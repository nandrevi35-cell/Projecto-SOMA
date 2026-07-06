import {
    buildDuplicateSuspectMessage,
    buildFullMatchMessage,
    buildLowConfidenceMessage,
    buildPartialMatchMessage,
} from './receipt-response-builder';

describe('buildFullMatchMessage', () => {
    it('incluye el nombre y el monto registrado', () => {
        const message = buildFullMatchMessage({ firstName: 'Jenny', amount: 20.5, seed: 3 });

        expect(message).toContain('Jenny');
        expect(message).toContain('20.50');
    });

    it('es determinístico: la misma semilla siempre da el mismo mensaje', () => {
        const a = buildFullMatchMessage({ firstName: 'Jenny', amount: 20.5, seed: 7 });
        const b = buildFullMatchMessage({ firstName: 'Jenny', amount: 20.5, seed: 7 });

        expect(a).toBe(b);
    });
});

describe('buildPartialMatchMessage', () => {
    it('incluye lo aplicado y lo que queda pendiente', () => {
        const message = buildPartialMatchMessage({ firstName: 'Jenny', applied: 19.5, remaining: 0.5, seed: 1 });

        expect(message).toContain('19.50');
        expect(message).toContain('0.50');
    });

    it('menciona el plazo solo cuando se pasa dueDateLabel', () => {
        const withDate = buildPartialMatchMessage({ firstName: 'Jenny', applied: 10, remaining: 10, dueDateLabel: '15 de julio', seed: 2 });
        const withoutDate = buildPartialMatchMessage({ firstName: 'Jenny', applied: 10, remaining: 10, seed: 2 });

        expect(withDate).toContain('15 de julio');
        expect(withoutDate).not.toContain('plazo');
    });
});

describe('buildLowConfidenceMessage', () => {
    it('nunca menciona un monto en dólares, sin importar la semilla', () => {
        // Recorre todas las semillas posibles (pools chicos) para asegurar que NINGUNA
        // variante confirme un valor no verificado -- es la regla que no se negocia.
        for (let seed = 0; seed < 20; seed++) {
            const message = buildLowConfidenceMessage({ firstName: 'Jenny', seed });
            expect(message).not.toMatch(/\$\s?\d/);
        }
    });

    it('incluye el nombre del destinatario', () => {
        const message = buildLowConfidenceMessage({ firstName: 'Jenny', seed: 4 });
        expect(message).toContain('Jenny');
    });
});

describe('buildDuplicateSuspectMessage', () => {
    it('nunca menciona un monto en dólares, sin importar la semilla', () => {
        for (let seed = 0; seed < 20; seed++) {
            const message = buildDuplicateSuspectMessage({ firstName: 'Jenny', seed });
            expect(message).not.toMatch(/\$\s?\d/);
        }
    });

    it('no confirma el registro -- pide revisión de un administrador', () => {
        const message = buildDuplicateSuspectMessage({ firstName: 'Jenny', seed: 5 });
        expect(message.toLowerCase()).toContain('administrador');
    });
});
