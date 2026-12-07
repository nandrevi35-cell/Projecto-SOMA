import { buildClosureReportMessage, installmentLabel, formatShortDate } from './closure-report';

describe('installmentLabel', () => {
    it('extrae la etiqueta de un notes de préstamo', () => {
        expect(installmentLabel('Capital 2/4 - Préstamo abc-123', '2026-06', 'Capital')).toBe('Capital 2/4');
        expect(installmentLabel('Interés 1/3 - Préstamo x', null, 'Interés')).toBe('Interés 1/3');
    });
    it('cae al period o fallback si el notes no calza', () => {
        expect(installmentLabel(null, '2026-06', 'Capital')).toBe('2026-06');
        expect(installmentLabel('otra cosa', null, 'Capital')).toBe('Capital');
    });
});

describe('formatShortDate', () => {
    it('usa el día de Ecuador aunque el servidor esté en UTC', () => {
        // Fin del 15 de junio en Ecuador = 16 de junio 04:59 UTC (así se guardan los vencimientos).
        expect(formatShortDate(new Date('2026-06-16T04:59:59.999Z'))).toBe('15/06/2026');
        expect(formatShortDate(new Date('2026-08-01T17:00:00Z'))).toBe('01/08/2026');
    });
});

describe('buildClosureReportMessage fecha', () => {
    it('un informe enviado a las 21:30 de Ecuador lleva la fecha de ese día, no la del día siguiente en UTC', () => {
        const t = buildClosureReportMessage({
            firstName: 'Ana', groupName: 'Grupo X', now: new Date('2026-07-16T02:30:00Z'), ahorroPropio: 0,
            deletedFeesCount: 0, deletedFeesTotal: 0, waivedInterestTotal: 0, consolidated: false, paid: [], pending: [],
        });
        expect(t).toContain('15 de julio de 2026');
    });
});

describe('buildClosureReportMessage', () => {
    const base = {
        firstName: 'Ana',
        groupName: 'Grupo X',
        now: new Date('2026-07-15T17:00:00Z'), // 15 de julio de 2026, mediodía en Ecuador
        ahorroPropio: 80,
        deletedFeesCount: 2,
        deletedFeesTotal: 20,
        waivedInterestTotal: 15,
        consolidated: true,
        paid: [
            { type: 'loan_capital', notes: 'Capital 1/3 - Préstamo abc', period: '2026-06', amount: 50, fineAmount: 0, status: 'paid', savingsApplied: 50 },
            { type: 'loan_interest', notes: 'Interés 1/3 - Préstamo abc', period: '2026-06', amount: 10, fineAmount: 2, status: 'paid', savingsApplied: 12 },
            { type: 'adminFee', notes: null, period: '2026-06', amount: 5, fineAmount: 0, status: 'paid', savingsApplied: 5 },
        ],
        pending: [
            { notes: 'Capital 3/3 - Préstamo abc', period: '2026-08', amount: 50, paidAmount: 0, dueDate: new Date('2026-08-16T04:59:59.999Z') },
        ],
    };

    it('encabezado, totales y desglose', () => {
        const t = buildClosureReportMessage(base);
        expect(t).toContain('*SOMA · Cierre de cuenta*\nGrupo: Grupo X\n15 de julio de 2026');
        expect(t).toContain('Hola, Ana.');
        expect(t).toContain('Ahorro que tenías: $80.00');
        expect(t).toContain('Total condonado: $35.00');           // 20 + 15
        expect(t).toContain('Cubierto con tu ahorro: $67.00');    // 50 + 12 + 5
        expect(t).toContain('Saldo final pendiente: *$50.00*');
    });

    it('sección condonado', () => {
        const t = buildClosureReportMessage(base);
        expect(t).toContain('2 cuotas mensuales: $20.00');
        expect(t).toContain('Interés futuro del préstamo: $15.00');
        expect(t).toContain('se consolidó en una sola cuota final');
    });

    it('líneas de préstamo (capital, interés con mora) y gestión', () => {
        const t = buildClosureReportMessage(base);
        expect(t).toContain('- Capital 1/3: $50.00 ✔️ pagada completa');
        expect(t).toContain('- Interés 1/3: $10.00 + mora $2.00 (por el atraso) = $12.00 ✔️ pagada completa');
        expect(t).toContain('- Cuota de gestión: $5.00');
    });

    it('excedente familiar y saldo pendiente', () => {
        const t = buildClosureReportMessage(base);
        expect(t).toContain('excedente de tu ahorro ($13.00)'); // 80 - 67
        expect(t).toContain('- Capital 3/3: $50.00 — vence el 15/08/2026');
        expect(t).toContain('Saldo final pendiente: *$50.00*');
    });

    it('sin pendiente ni condonado -> cierre sin deuda', () => {
        const t = buildClosureReportMessage({
            firstName: 'Beto', groupName: 'G', now: new Date(2026, 0, 5),
            ahorroPropio: 0, deletedFeesCount: 0, deletedFeesTotal: 0, waivedInterestTotal: 0, consolidated: false,
            paid: [], pending: [],
        });
        expect(t).toContain('No tienes ningún saldo pendiente. Tu cuenta queda cerrada sin deuda.');
        expect(t).not.toContain('Se te perdonó:');
    });
});
