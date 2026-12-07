import { adminFeePayoutConfig, advanceOutstanding, payoutTotals, periodLabel, planAdminFeeCover } from './admin-fee-payout';
import { buildAdminFeeCoverFamilyMessage, buildAdminFeeCoverMessage, buildAdminFeePayoutAdminMessage } from './admin-fee-payout-message';

const UUID = '0b6f6a2e-4d1c-4b52-9a39-3c2f1d7e9a11';

describe('configuración del pago de gestión', () => {
    it('solo está encendido con cuenta personal y mes de inicio válidos', () => {
        expect(adminFeePayoutConfig({ adminFeePayout: { enabled: true, recipientUserId: UUID, since: '2027-01' } }))
            .toEqual({ enabled: true, recipientUserId: UUID, since: '2027-01' });
        expect(adminFeePayoutConfig({ adminFeePayout: { enabled: true, recipientUserId: 'admin', since: '2027-01' } }).enabled).toBe(false);
        expect(adminFeePayoutConfig({ adminFeePayout: { enabled: true, recipientUserId: UUID, since: '2027-13' } }).enabled).toBe(false);
        expect(adminFeePayoutConfig(null)).toEqual({ enabled: false, recipientUserId: null, since: null });
    });
});

describe('cómo se cubre la gestión del corte', () => {
    const c = (userId: string, period: string, paidCents: number, chargeId = `${userId}-${period}`) =>
        ({ chargeId, userId, period, amountCents: 50, paidCents });

    it('lo pagado va tal cual; lo que falta sale de la cuota, luego del agasajo y al final del grupo', () => {
        const items = planAdminFeeCover(
            [c('ana', '2027-01', 50), c('beto', '2027-01', 0), c('caro', '2027-01', 20), c('dani', '2027-01', 0)],
            new Map([['beto', { fee: 2000, agasajo: 0 }], ['caro', { fee: 10, agasajo: 100 }], ['dani', { fee: 0, agasajo: 0 }]]),
        );
        const by = Object.fromEntries(items.map((i) => [i.userId, [i.paidBeforeCents, i.fromFeeCents, i.fromAgasajoCents, i.fromFundCents]]));
        expect(by).toEqual({ ana: [50, 0, 0, 0], beto: [0, 50, 0, 0], caro: [20, 10, 20, 0], dani: [0, 0, 0, 50] });
        expect(payoutTotals(items)).toEqual({ totalCents: 200, paidCents: 70, savingsCents: 80, fundCents: 50, paidCount: 1, coveredCount: 3 });
    });

    it('varios meses del mismo socio no usan dos veces el mismo ahorro', () => {
        const available = new Map([['beto', { fee: 70, agasajo: 0 }]]);
        const items = planAdminFeeCover([c('beto', '2027-02', 0), c('beto', '2027-01', 0)], available);
        expect(items.map((i) => [i.period, i.fromFeeCents, i.fromFundCents])).toEqual([['2027-01', 50, 0], ['2027-02', 20, 30]]);
        expect(available.get('beto')).toEqual({ fee: 70, agasajo: 0 }); // no modifica el mapa recibido
    });

    it('un ahorro negativo cuenta como cero y un pago mayor que el monto no sobra', () => {
        const items = planAdminFeeCover([c('eva', '2027-01', 80)], new Map([['eva', { fee: -500, agasajo: -1 }]]));
        expect(items[0]).toMatchObject({ paidBeforeCents: 50, fromFeeCents: 0, fromFundCents: 0 });
        const empty = planAdminFeeCover([c('eva', '2027-01', 0)], new Map([['eva', { fee: -500, agasajo: -1 }]]));
        expect(empty[0]).toMatchObject({ fromFeeCents: 0, fromAgasajoCents: 0, fromFundCents: 50 });
    });
});

describe('anticipo abierto (igual que la vista admin_fee_advances)', () => {
    const item = { amountCents: 50, fromFeeCents: 20, fromAgasajoCents: 10, fromFundCents: 20 };
    it('sin pagar, todo sigue anticipado', () => {
        expect(advanceOutstanding(item, 0)).toEqual({ deficit: 50, fee: 20, agasajo: 10, fund: 20 });
    });
    it('al pagar, vuelve primero el ahorro de cuota, luego el de agasajo y al final lo del grupo', () => {
        expect(advanceOutstanding(item, 15)).toEqual({ deficit: 35, fee: 5, agasajo: 10, fund: 20 });
        expect(advanceOutstanding(item, 25)).toEqual({ deficit: 25, fee: 0, agasajo: 5, fund: 20 });
        expect(advanceOutstanding(item, 40)).toEqual({ deficit: 10, fee: 0, agasajo: 0, fund: 10 });
        expect(advanceOutstanding(item, 50)).toEqual({ deficit: 0, fee: 0, agasajo: 0, fund: 0 });
    });
    it('si falta más de lo anticipado (se borró un pago), lo pone el grupo', () => {
        expect(advanceOutstanding({ amountCents: 50, fromFeeCents: 0, fromAgasajoCents: 0, fromFundCents: 0 }, 0)).toEqual({ deficit: 50, fee: 0, agasajo: 0, fund: 50 });
    });
});

describe('textos del pago de gestión', () => {
    const SECOND_PERSON = /\b(tu|tus|pagues|debes)\b/i;
    const body = (text: string) => text.split('\n').filter((line) => !/^Hola,/.test(line)).join('\n');

    it('al socio: qué se tomó de su ahorro y que sigue pendiente, sin multa', () => {
        const text = buildAdminFeeCoverMessage({ firstName: 'Ana', groupName: 'Grupo 2027', period: '2027-01', dueDate: '2027-01-13T04:59:59.999Z', amount: 0.5, fromSavings: 0.5, fromFund: 0 });
        expect(text).toContain('*enero* ($0.50) vencía el 12/01/2027');
        expect(text).toContain('Se tomaron $0.50 de tu ahorro.');
        expect(text).toContain('sigue pendiente y no tiene multa');
        expect(text).toContain('tu ahorro vuelve a quedar completo');
    });

    it('a quien recibe los avisos de otra persona le habla en tercera persona', () => {
        const text = buildAdminFeeCoverMessage({ firstName: 'Eva', recipientName: 'Rosa', groupName: 'G', period: '2027-02', dueDate: '2027-02-13T04:59:59.999Z', amount: 0.5, fromSavings: 0.2, fromFund: 0.3 });
        expect(text).toContain('Te escribimos por Eva');
        expect(text).toContain('del ahorro de Eva y el grupo puso $0.30');
        expect(text).toContain('Cuando Eva la pague');
        expect(body(text)).not.toMatch(SECOND_PERSON);
    });

    it('a un jefe con varias personas: un solo mensaje y concordancia de plural', () => {
        const text = buildAdminFeeCoverFamilyMessage({ recipientName: 'Rosa', groupName: 'G', entries: [
            { firstName: 'Eva', own: false, period: '2027-01', amount: 0.5, fromSavings: 0.5, fromFund: 0 },
            { firstName: 'Luis', own: false, period: '2027-01', amount: 0.5, fromSavings: 0, fromFund: 0.5 },
        ] });
        expect(text).toContain('las cuotas de gestión de Eva y Luis: vencían y no estaban pagadas');
        expect(text).toContain('Las cuotas de gestión siguen pendientes');
        expect(body(text)).not.toMatch(SECOND_PERSON);
    });

    it('a la administración: el total, de dónde salió y cuántos la deben', () => {
        const text = buildAdminFeePayoutAdminMessage({ groupName: 'G', period: '2027-01', recipientName: 'Andrade - Nixon', total: 13.5, paid: 10, paidCount: 20, savings: 3, fund: 0.5, coveredCount: 7 });
        expect(text).toContain(`La gestión de *${periodLabel('2027-01')}* salió del grupo: *$13.50*`);
        expect(text).toContain('Puesta por el grupo: $0.50');
        expect(text).toContain('7 socios todavía la deben');
        const allPaid = buildAdminFeePayoutAdminMessage({ groupName: 'G', period: '2027-01', recipientName: 'X', total: 14, paid: 14, paidCount: 28, savings: 0, fund: 0, coveredCount: 0 });
        expect(allPaid).not.toContain('deben');
    });
});
