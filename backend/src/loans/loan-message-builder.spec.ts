import { buildLoanPlanMessage, LoanPlanInstallment } from './loan-message-builder';

describe('buildLoanPlanMessage', () => {
    // Préstamo $600, 4 meses, 5% mensual -> capital 150/mes, interés 30/mes, cuota 180,
    // interés total 120, total a pagar 720. Cuotas Ago-Nov 2026.
    const uniformInstallments: LoanPlanInstallment[] = [
        { period: '2026-08', capital: 150, interest: 30 },
        { period: '2026-09', capital: 150, interest: 30 },
        { period: '2026-10', capital: 150, interest: 30 },
        { period: '2026-11', capital: 150, interest: 30 },
    ];

    const base = {
        firstName: 'Juan',
        amount: 600,
        interestRate: 5,
        termMonths: 4,
        installments: uniformInstallments,
        seed: 0,
    };

    it('incluye monto, interés %, cuota mensual, interés total y total a pagar', () => {
        const msg = buildLoanPlanMessage(base);
        expect(msg).toContain('Juan');
        expect(msg).toContain('Monto otorgado: $600.00');
        expect(msg).toContain('5% mensual');
        expect(msg).toContain('$30.00/mes');
        expect(msg).toContain('Cuota mensual: $180.00');
        expect(msg).toContain('$150.00 de lo prestado + $30.00 de interés');
        expect(msg).toContain('Total de intereses: $120.00');
        expect(msg).toContain('Total a pagar: $720.00');
    });

    it('lista cada cuota con su mes y fecha de vencimiento (día 15)', () => {
        const msg = buildLoanPlanMessage(base);
        expect(msg).toContain('1. Ago 2026 — vence el 15/08/2026 — $180.00');
        expect(msg).toContain('4. Nov 2026 — vence el 15/11/2026 — $180.00');
        expect(msg).toContain('Cada cuota vence el día 15 del mes.');
        expect(msg).toContain('desde Ago 2026 hasta Nov 2026');
    });

    it('marca "variable" cuando las cuotas no son iguales (reestructura)', () => {
        const msg = buildLoanPlanMessage({
            ...base,
            installments: [
                { period: '2026-08', capital: 150, interest: 30 },
                { period: '2026-09', capital: 200, interest: 30 },
            ],
            termMonths: 2,
        });
        expect(msg).toContain('Cuota mensual: variable (ver calendario)');
        // El total sigue siendo la suma real de las cuotas.
        expect(msg).toContain('Total a pagar: $410.00');
    });

    it('cuando solo la última cuota ajusta centavos (100 / 3) no la llama "variable"', () => {
        const msg = buildLoanPlanMessage({
            ...base,
            amount: 100,
            termMonths: 3,
            installments: [
                { period: '2026-08', capital: 33.33, interest: 5 },
                { period: '2026-09', capital: 33.33, interest: 5 },
                { period: '2026-10', capital: 33.34, interest: 5 },
            ],
        });
        expect(msg).toContain('Cuota mensual: $38.33 (la última, $38.34, ajusta los centavos)');
        expect(msg).toContain('$33.33 de lo prestado + $5.00 de interés');
        expect(msg).not.toContain('variable');
        // El total es exactamente lo prestado más el interés: 100 + 15.
        expect(msg).toContain('Total a pagar: $115.00');
    });

    it('para 1 sola cuota usa formato de pago único: sin calendario ni "Cuota mensual" redundantes', () => {
        const msg = buildLoanPlanMessage({
            ...base,
            installments: [{ period: '2026-08', capital: 300, interest: 15 }],
            termMonths: 1,
            amount: 300,
        });
        expect(msg).toContain('Plazo: 1 mes (pago único)');
        expect(msg).toContain('A pagar: $315.00 ($300.00 de lo prestado + $15.00 de interés)');
        expect(msg).toContain('Fecha límite: 15/08/2026');
        // No debe repetir el mismo número en calendario / resumen mensual.
        expect(msg).not.toContain('Calendario de cuotas');
        expect(msg).not.toContain('Cuota mensual');
        expect(msg).not.toContain('Total a pagar');
        expect(msg).not.toContain('Pagas desde');
    });

    it('el seed varía saludo/cierre pero mantiene el detalle financiero', () => {
        const a = buildLoanPlanMessage({ ...base, seed: 1 });
        const b = buildLoanPlanMessage({ ...base, seed: 2 });
        expect(a).toContain('Total a pagar: $720.00');
        expect(b).toContain('Total a pagar: $720.00');
    });

    it('resume los planes largos y ofrece el detalle autenticado en SOMA', () => {
        const installments = Array.from({ length: 12 }, (_, i) => ({
            period: `2026-${String(i + 1).padStart(2, '0')}`, capital: 50, interest: 5,
        }));
        const msg = buildLoanPlanMessage({ ...base, termMonths: 12, installments, groupSlug: 'ahorro-2026' });
        expect(msg).toContain('… y 9 cuotas intermedias');
        expect(msg).toContain('https://bancasoma.online/groups/ahorro-2026');
        expect(msg).not.toContain('6. Jun');
        expect(msg).toContain('Total a pagar: $660.00');
    });

    it('usa el día de pago real del grupo, no un 15 fijo', () => {
        // Fin del día 10 en Ecuador = día 11 a las 04:59 UTC.
        const msg = buildLoanPlanMessage({
            ...base,
            installments: uniformInstallments.map((r) => ({ ...r, dueDate: `${r.period}-11T04:59:59.999Z` })),
        });
        expect(msg).toContain('1. Ago 2026 — vence el 10/08/2026 — $180.00');
        expect(msg).toContain('Cada cuota vence el día 10 del mes.');
        expect(msg).not.toContain('día 15');
    });
});
