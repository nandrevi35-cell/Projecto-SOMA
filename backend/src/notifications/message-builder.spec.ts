import { buildConsolidatedMessage, buildFamilyMessage, buildSuspendedDebtReminderMessage, DebtLine, describeFine } from './message-builder';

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
        expect(msg).toContain('$40.00 + $2.00 de multa'); // 20+20 base, 2 de multa
        expect(msg).toContain('• Préstamo');
        expect(msg).toContain('$50.00');
    });

    it('total = suma de base + multa de todos los ítems', () => {
        const msg = buildConsolidatedMessage({ firstName: 'Juan', items, seed: 1, variant: 0 });
        expect(msg).toContain('Total pendiente: $92.00*'); // 20+20+2+50
    });

    it('incluye el aviso de multa cuando hay mora', () => {
        const msg = buildConsolidatedMessage({ firstName: 'Juan', items, seed: 1, variant: 0 });
        expect(msg).toContain('⚠️ El total incluye una multa por pagar después de la fecha límite.');
        expect(msg).not.toContain('suben cada día'); // la multa de estos ítems no es diaria
    });

    it('explica cada multa en palabras y avisa si sube cada día', () => {
        const msg = buildConsolidatedMessage({ firstName: 'Juan', seed: 1, variant: 0, items: [
            { concept: 'Cuota mensual', pending: 140, fine: 28, period: '2026-10', dueShort: '15/10',
                fineDetail: describeFine(140, 5, { fineType: 'step_cumulative', fineInitialPercentage: 12.5, fineDailyPercentageStep: 2.5 }),
                fineGrowsDaily: true },
        ] });
        expect(msg).toContain('   Fecha límite: 15/10');
        expect(msg).toContain('   Multa de Oct: $28.00 (5 días de atraso: 12.5 % de $140.00 al pasar la fecha límite, más 2.5 % por cada día siguiente)');
        expect(msg).toContain('Esa multa sube cada día hasta que se pague.');
        expect(msg).not.toContain('venc.');
    });

    it('sin multa: no incluye la línea de aviso', () => {
        const clean: DebtLine[] = [{ concept: 'Aporte', pending: 10, fine: 0, period: '2026-06' }];
        const msg = buildConsolidatedMessage({ firstName: 'Ana', items: clean, seed: 3, variant: 0 });
        expect(msg).not.toContain('⚠️');
        expect(msg).toContain('Total pendiente: $10.00*');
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
        // La deuda propia se etiqueta «Tu cuenta», la del familiar con su nombre.
        expect(msg).toContain('*Tu cuenta:*');
        expect(msg).toContain('*Maria:*');
        expect(msg).toContain('Esto es lo que tiene por pagar cada persona:');
        expect(msg).toContain('Total pendiente: $70.00*');
    });

    it('un solo aportante no agrega etiqueta de nombre', () => {
        const msg = buildFamilyMessage({
            recipientFirstName: 'Ana',
            contributors: [{ label: 'Ana', items: [{ concept: 'Aporte', pending: 15, fine: 0 }] }],
            seed: 2, variant: 0,
        });
        expect(msg).not.toContain('*Ana:*'); // sin etiqueta cuando es uno solo
        expect(msg).toContain('Total pendiente: $15.00*');
    });
});

describe('recordatorio como lo arma el servicio (la deuda propia llega como «Tu cuenta»)', () => {
    const items = [{ concept: 'Cuota mensual', pending: 20, fine: 0, period: '2026-12', dueShort: '15/12' }];

    it('una sola persona: sin «cada persona» ni etiqueta «Tu cuenta»', () => {
        // Antes TODOS los recordatorios de una persona decían «lo que tiene por pagar cada
        // persona» y «*Tu cuenta:*», porque el servicio etiqueta la deuda propia así.
        for (const variant of [0, 1]) {
            const msg = buildFamilyMessage({ recipientFirstName: 'Ana', groupName: 'G', contributors: [{ label: 'Tu cuenta', items, own: true }], seed: 1, variant });
            expect(msg).toContain('Esto es lo que tienes por pagar:');
            expect(msg).not.toContain('cada persona');
            expect(msg).not.toContain('*Tu cuenta:*');
        }
    });

    it('al responsable de SOMA le dice que escribe como responsable', () => {
        const msg = buildFamilyMessage({ recipientFirstName: 'Nixon', contributors: [{ label: 'SOMA', items, own: false, isSoma: true }], seed: 0, variant: 1 });
        expect(msg).toContain('Te escribimos como responsable de SOMA');
        expect(msg).toContain('Esto es lo que tiene por pagar *SOMA*:');
        expect(msg).not.toMatch(/estado de tu cuenta|Si ya pagaste/);
    });

    it('jefe con su deuda y la de un familiar: etiqueta cada una', () => {
        const msg = buildFamilyMessage({ recipientFirstName: 'Rosa', contributors: [
            { label: 'Tu cuenta', items, own: true }, { label: 'Eva', items, own: false },
        ], seed: 0, variant: 0 });
        expect(msg).toContain('*Tu cuenta:*');
        expect(msg).toContain('*Eva:*');
        expect(msg).toContain('Total pendiente: $40.00*');
    });
});

describe('buildSuspendedDebtReminderMessage', () => {
    const args = { totalPending: 206.69, monthlyMinimum: 51.67, monthName: 'septiembre' };

    it('comunica el mínimo exigido del mes y el saldo real, sin cuotas originales', () => {
        const msg = buildSuspendedDebtReminderMessage({ firstName: 'Arleth', ...args, seed: 1 });
        expect(msg).toContain('Arleth');
        expect(msg).toContain('este mes (septiembre) paga al menos *$51.67*');
        expect(msg).toContain('todavía debes *$206.69*');
        expect(msg).not.toContain('regularización');
        expect(msg).not.toContain('Capital 2/4');
    });

    it('aclara que el saldo no genera multas ni intereses por mora', () => {
        const msg = buildSuspendedDebtReminderMessage({ firstName: 'Arleth', ...args, seed: 1 });
        expect(msg).toContain('Esta deuda no genera multas ni intereses.');
    });

    it('nunca menciona multas cobradas ni política de recargos (a diferencia del recordatorio normal)', () => {
        const msg = buildSuspendedDebtReminderMessage({ firstName: 'Arleth', ...args, seed: 1 });
        expect(msg).not.toContain('⚠️');
        expect(msg.toLowerCase()).not.toContain('recargo');
    });

    it('es determinístico para los mismos argumentos', () => {
        const a = buildSuspendedDebtReminderMessage({ firstName: 'Milton', ...args, seed: 5 });
        const b = buildSuspendedDebtReminderMessage({ firstName: 'Milton', ...args, seed: 5 });
        expect(a).toBe(b);
    });

    it('semillas distintas producen saludo/intro distintos (no siempre el mismo texto)', () => {
        const seeds = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(seed =>
            buildSuspendedDebtReminderMessage({ firstName: 'Milton', ...args, seed }));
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
        expect(msg).toContain('Hola, Ana. Te escribimos por Luis.');
        expect(msg).toContain('Esto es lo que tiene por pagar *Luis*:');
        expect(msg).toContain('Si ya se pagó, envía el comprobante');
        expect(msg).not.toContain('tu cuenta');
        expect(msg).toContain('15/09');
        expect(msg).not.toContain('siga incrementando');
        expect(msg).toContain('$22.00');
    });
    it('muestra estado y siguiente paso sin prometer que el pago ya fue registrado', () => {
        const msg = buildConsolidatedMessage({ firstName: 'Ana', items: [{ concept: 'Aporte', pending: 10, fine: 0 }], seed: 1, variant: 0 });
        expect(msg).toContain('*SOMA · Valores pendientes*');
        expect(msg).toContain('Si ya pagaste, envía tu comprobante');
        expect(msg).not.toContain('quedó registrado');
    });
});
