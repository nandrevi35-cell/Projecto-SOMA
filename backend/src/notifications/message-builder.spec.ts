import { buildConsolidatedMessage, buildFamilyMessage, DebtLine } from './message-builder';

// message-builder arma el texto de TODAS las notificaciones de recordatorio (día 1 /
// día 15 / multas). No se testea el phrase-pool exacto (cambia), sino la estructura y
// los NÚMEROS: agrupación por concepto, total y línea de multa.

describe('buildConsolidatedMessage', () => {
    const items: DebtLine[] = [
        { concept: 'Aporte', pending: 20, fine: 0, period: '2026-06' },
        { concept: 'Aporte', pending: 20, fine: 2, period: '2026-07' }, // con multa
        { concept: 'Préstamo', pending: 50, fine: 0, period: '2026-07' },
    ];

    it('saluda por nombre y agrupa la deuda por concepto', () => {
        const msg = buildConsolidatedMessage({ firstName: 'Juan', items, seed: 1, variant: 0 });
        expect(msg).toContain('Juan');
        expect(msg).toContain('• Aporte');
        expect(msg).toContain('$40.00 + $2.00 multa'); // 20+20 base, 2 de multa
        expect(msg).toContain('• Préstamo');
        expect(msg).toContain('$50.00');
    });

    it('total = suma de base + multa de todos los ítems', () => {
        const msg = buildConsolidatedMessage({ firstName: 'Juan', items, seed: 1, variant: 0 });
        expect(msg).toContain('Total a pagar: $92.00*'); // 20+20+2+50
    });

    it('incluye el aviso de multa cuando hay mora', () => {
        const msg = buildConsolidatedMessage({ firstName: 'Juan', items, seed: 1, variant: 0 });
        expect(msg).toContain('🚨');
        expect(msg.toLowerCase()).toContain('multa');
    });

    it('sin multa: no incluye la línea 🚨', () => {
        const clean: DebtLine[] = [{ concept: 'Aporte', pending: 10, fine: 0, period: '2026-06' }];
        const msg = buildConsolidatedMessage({ firstName: 'Ana', items: clean, seed: 3, variant: 0 });
        expect(msg).not.toContain('🚨');
        expect(msg).toContain('Total a pagar: $10.00*');
    });

    it('es determinístico para los mismos argumentos', () => {
        const a = buildConsolidatedMessage({ firstName: 'Juan', items, seed: 7, variant: 2 });
        const b = buildConsolidatedMessage({ firstName: 'Juan', items, seed: 7, variant: 2 });
        expect(a).toBe(b);
    });
});

describe('buildFamilyMessage', () => {
    it('con varios aportantes etiqueta cada bloque y suma el total', () => {
        const msg = buildFamilyMessage({
            recipientFirstName: 'Juan',
            contributors: [
                { label: 'Juan', items: [{ concept: 'Aporte', pending: 20, fine: 0 }] },
                { label: 'Maria', items: [{ concept: 'Préstamo', pending: 50, fine: 0 }] },
            ],
            seed: 1, variant: 0,
        });
        expect(msg).toContain('*Juan:*');
        expect(msg).toContain('*Maria:*');
        expect(msg).toContain('Total a pagar: $70.00*');
    });

    it('un solo aportante no agrega etiqueta de nombre', () => {
        const msg = buildFamilyMessage({
            recipientFirstName: 'Ana',
            contributors: [{ label: 'Ana', items: [{ concept: 'Aporte', pending: 15, fine: 0 }] }],
            seed: 2, variant: 0,
        });
        expect(msg).not.toContain('*Ana:*'); // sin etiqueta cuando es uno solo
        expect(msg).toContain('Total a pagar: $15.00*');
    });
});
