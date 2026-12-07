import {
    buildGroupActivityMessage,
    buildGroupCollectionSummaryMessage,
    buildGroupLoansMessage,
    buildGroupMonthStartMessage,
    collectedByConcept,
    dueDayOf,
    ecuadorMidnightUtc,
    groupChatConfig,
    monthStartFor,
    summaryDate,
    summaryMonthFor,
    testWrap,
} from './group-chat';
import { WhatsAppService } from '../whatsapp.service';

describe('mensajes al grupo de WhatsApp', () => {
    it('la configuración nace apagada y en prueba', () => {
        expect(groupChatConfig(undefined)).toEqual({ enabled: false, test: true, since: null });
        expect(groupChatConfig({ groupChat: { enabled: true, test: false, since: '2026-12-07T10:00:00.000Z' } }))
            .toEqual({ enabled: true, test: false, since: '2026-12-07T10:00:00.000Z' });
        expect(groupChatConfig({ groupChat: { enabled: 'true', since: 'ayer' } })).toEqual({ enabled: false, test: true, since: null });
    });

    it('el resumen va el día siguiente al vencimiento, también a fin de mes', () => {
        expect(summaryDate(2027, 0, 12)).toBe('2027-01-13');
        expect(dueDayOf(2027, 1, 31)).toBe(28);
        expect(summaryDate(2027, 1, 31)).toBe('2027-03-01');
        expect(summaryDate(2027, 11, 31)).toBe('2028-01-01');
    });

    it('el resumen y el saludo pueden salir hasta 2 días tarde, nunca antes', () => {
        expect(summaryMonthFor('2027-01-12', 2027, 12)).toBeNull();
        expect(summaryMonthFor('2027-01-13', 2027, 12)).toEqual({ year: 2027, month0: 0 });
        expect(summaryMonthFor('2027-01-15', 2027, 12)).toEqual({ year: 2027, month0: 0 });
        expect(summaryMonthFor('2027-01-16', 2027, 12)).toBeNull();
        expect(summaryMonthFor('2026-12-13', 2027, 12)).toBeNull();
        expect(monthStartFor('2027-03-01', 2027)).toEqual({ year: 2027, month0: 2 });
        expect(monthStartFor('2027-03-03', 2027)).toEqual({ year: 2027, month0: 2 });
        expect(monthStartFor('2027-03-04', 2027)).toBeNull();
        expect(monthStartFor('2026-12-01', 2027)).toBeNull();
    });

    it('la medianoche de Ecuador es las 05:00 UTC', () => {
        expect(ecuadorMidnightUtc('2027-01-13')).toBe('2027-01-13 05:00:00');
    });

    it('lo recaudado separa las multas y nunca cuenta la gestión', () => {
        const { lines, total } = collectedByConcept([
            { type: 'fee', amount: '522.50', fine: '2.50' },
            { type: 'adminFee', amount: '13.00', fine: '0' },
            { type: 'loan_capital', amount: 100, fine: 0 },
            { type: 'loan_interest', amount: 10.65, fine: 0.65 },
            { type: 'fine', amount: 4, fine: 0 },
            { type: 'extra_savings', amount: 20, fine: 0 },
        ]);
        expect(lines).toEqual([
            { label: 'Cuotas mensuales', amount: 520 },
            { label: 'Préstamos devueltos', amount: 100 },
            { label: 'Intereses de préstamos', amount: 10 },
            { label: 'Ahorro extra', amount: 20 },
            { label: 'Multas', amount: 7.15 },
        ]);
        expect(total).toBe(657.15);
    });

    it('enero: bienvenida al ciclo y reglas solo si se enviaron', () => {
        const withRules = buildGroupMonthStartMessage({ month0: 0, firstOfCycle: true, membersNotified: true, rulesSent: true, dueDay: 12 });
        expect(withRules).toContain('SOMA');
        expect(withRules).toContain('ya recibió por privado lo que tiene pendiente y las reglas del grupo');
        expect(withRules).toContain('*12 de enero*');
        const pending = buildGroupMonthStartMessage({ month0: 0, firstOfCycle: true, membersNotified: false, rulesSent: false, dueDay: 12 });
        expect(pending).not.toContain('ya recibió');
    });

    it('otros meses: solo dice que se avisó a cada uno si de verdad salió', () => {
        const sent = buildGroupMonthStartMessage({ month0: 4, firstOfCycle: false, membersNotified: true, rulesSent: false, dueDay: 12 });
        expect(sent).toContain('Inicio de mayo');
        expect(sent).toContain('ya recibió por privado');
        const notSent = buildGroupMonthStartMessage({ month0: 4, firstOfCycle: false, membersNotified: false, rulesSent: false, dueDay: 12 });
        expect(notSent).not.toContain('ya recibió');
    });

    it('el resumen nombra a quien no pagó a tiempo con su conteo del ciclo', () => {
        const text = buildGroupCollectionSummaryMessage({
            month0: 1,
            collected: [{ label: 'Cuotas mensuales', amount: 500 }],
            total: 500,
            loans: [{ name: 'Pérez - Ana', amount: 300 }],
            available: 1200,
            defaulters: [{ name: 'Mora - Luis', count: 2, limit: 3 }, { name: 'Vera - Eva', count: 1, limit: 0 }],
        });
        expect(text).toContain('Resumen de febrero');
        expect(text).toContain('$500.00');
        expect(text).toContain('*Pérez - Ana*: $300.00');
        expect(text).toContain('$1,200.00');
        expect(text).toContain('*Mora - Luis*: 2 meses con atraso de 3 permitidos en el ciclo');
        expect(text).toContain('*Vera - Eva*: 1 mes con atraso en el ciclo');
        expect(text).not.toContain('Todos pagaron');
    });

    it('sin atrasos, felicita al grupo; sin pagos, lo dice', () => {
        const text = buildGroupCollectionSummaryMessage({ month0: 1, collected: [], total: 0, loans: [], available: 0, defaulters: [] });
        expect(text).toContain('¡Todos pagaron a tiempo este mes!');
        expect(text).toContain('todavía no hay pagos');
        expect(text).toContain('ninguno en este período');
    });

    it('préstamos y actividades, uno o varios, con lo disponible', () => {
        expect(buildGroupLoansMessage({ loans: [{ name: 'Pérez - Ana', amount: 300 }], available: 950 }))
            .toContain('Se entregó un préstamo de *$300.00* a *Pérez - Ana*');
        const many = buildGroupLoansMessage({ loans: [{ name: 'A', amount: 100 }, { name: 'B', amount: 200 }], available: 50 });
        expect(many).toContain('Nuevos préstamos');
        expect(many).toContain('$50.00');
        expect(buildGroupActivityMessage({ activities: [{ name: 'Rifa', amount: 150 }], available: 800 }))
            .toContain('se tomaron *$150.00* de la caja');
    });

    it('los nombres no pueden meter formato de WhatsApp', () => {
        expect(buildGroupLoansMessage({ loans: [{ name: '*Ana*_', amount: 1 }], available: 0 })).not.toContain('**Ana*');
    });

    it('en prueba, el mensaje avisa que es una prueba', () => {
        expect(testWrap('hola')).toMatch(/^🧪 \*Prueba/);
    });

    it('un chat de grupo se envía tal cual y un teléfono se normaliza', () => {
        const wa = new WhatsAppService();
        expect(WhatsAppService.isGroupJid('120363012345678901@g.us')).toBe(true);
        expect(wa.formatNumber('120363012345678901@g.us')).toBe('120363012345678901@g.us');
        expect(wa.formatNumber('0991234567')).toBe('593991234567');
        expect(WhatsAppService.isGroupJid('0991234567')).toBe(false);
    });
});
