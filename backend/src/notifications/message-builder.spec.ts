import { buildConsolidatedMessage, buildFamilyMessage, buildSuspendedDebtReminderMessage, DebtLine } from './message-builder';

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

describe('buildSuspendedDebtReminderMessage', () => {
    const installments = [
        { label: 'Capital 2/4', amount: 94.19, dueShort: ' -- vence 15/jul' },
        { label: 'Capital 3/4', amount: 112.50, dueShort: ' -- vence 15/ago' },
    ];

    it('lista cada cuota con su monto y suma el total pendiente', () => {
        const msg = buildSuspendedDebtReminderMessage({ firstName: 'Arleth', installments, seed: 1 });
        expect(msg).toContain('Arleth');
        expect(msg).toContain('• Capital 2/4: $94.19 -- vence 15/jul');
        expect(msg).toContain('• Capital 3/4: $112.50 -- vence 15/ago');
        expect(msg).toContain('Total pendiente: $206.69*'); // 94.19 + 112.50
    });

    it('aclara que el saldo no genera multa por mora', () => {
        const msg = buildSuspendedDebtReminderMessage({ firstName: 'Arleth', installments, seed: 1 });
        expect(msg.toLowerCase()).toContain('no genera multa por mora');
    });

    it('nunca menciona multas cobradas ni política de recargos (a diferencia del recordatorio normal)', () => {
        const msg = buildSuspendedDebtReminderMessage({ firstName: 'Arleth', installments, seed: 1 });
        expect(msg).not.toContain('🚨');
        expect(msg.toLowerCase()).not.toContain('recargo');
    });

    it('es determinístico para los mismos argumentos', () => {
        const a = buildSuspendedDebtReminderMessage({ firstName: 'Milton', installments, seed: 5 });
        const b = buildSuspendedDebtReminderMessage({ firstName: 'Milton', installments, seed: 5 });
        expect(a).toBe(b);
    });

    it('semillas distintas producen saludo/intro distintos (no siempre el mismo texto)', () => {
        const seeds = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(seed =>
            buildSuspendedDebtReminderMessage({ firstName: 'Milton', installments, seed }));
        expect(new Set(seeds).size).toBeGreaterThan(1);
    });
});


describe('claridad financiera del recordatorio', () => {
    it('no cuenta capital e interés como dos cuotas y conserva los años', () => {
        const msg = buildFamilyMessage({ recipientFirstName: 'Ana', groupName: 'Ahorro', contributors: [{ label: 'Ana', items: [
            { concept: 'Préstamo', pending: 100, fine: 0, period: '2025-12' },
            { concept: 'Préstamo', pending: 5, fine: 0, period: '2025-12' },
            { concept: 'Préstamo', pending: 100, fine: 0, period: '2026-01' },
        ] }], seed: 0, variant: 0 });
        expect(msg).not.toContain('cuotas');
        expect(msg).toContain('Dic 2025, Ene 2026');
        expect(msg).toContain('Grupo: Ahorro');
        expect(msg).toContain('$205.00');
        expect(msg).not.toContain('no generan multas');
    });
    it('identifica un único dependiente cuando recibe el representante', () => {
        const msg = buildFamilyMessage({ recipientFirstName: 'Ana', contributors: [{ label: 'Luis', items: [{ concept: 'Aporte', pending: 20, fine: 2, dueShort: '15/09', period: '2026-09' }] }], seed: 0, variant: 0 });
        expect(msg).toContain('*Luis:*');
        expect(msg).toContain('15/09');
        expect(msg).not.toContain('siga incrementando');
        expect(msg).toContain('$22.00');
    });
});
