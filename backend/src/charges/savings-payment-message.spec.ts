import { buildCloseoutFundDebitMessage, buildSavingsPaymentMemberMessage, buildSavingsPaymentPayerMessage } from './savings-payment-message';

// docs/pagar-con-ahorro.md: caso real del 15 dic 2026: una socia pagó con el ahorro de otro socio.
describe('avisos de «Pagar con ahorro»', () => {
    const items = [
        { type: 'loan_capital', period: '2026-12', amount: 100 },
        { type: 'loan_capital', period: '2026-12', amount: 100 },
        { type: 'loan_interest', period: '2026-12', amount: 10.5 },
    ];

    it('al socio: cuánto, con el ahorro de quién y qué se pagó (tramos del mismo cargo sumados)', () => {
        const text = buildSavingsPaymentMemberMessage({ firstName: 'Ana', groupName: 'Grupo 2026', payerName: 'Mora Díaz - Luis Alberto', amount: 210.5, items, stillOwed: 0 });
        expect(text).toContain('Hola, Ana.');
        expect(text).toContain('se pagaron *$210.50* de tus valores pendientes, con el ahorro de *Mora Díaz - Luis Alberto*');
        expect(text).toContain('• Préstamo (capital) de diciembre: *$200.00*');
        expect(text).toContain('Ya no tienes nada más por pagar en este grupo.');
    });

    it('lo lee su jefe de familia: tercera persona', () => {
        const text = buildSavingsPaymentMemberMessage({ firstName: 'Eva', recipientName: 'Ana', groupName: 'Grupo 2026', payerName: null, amount: 20, items: items.slice(2), stillOwed: 5 });
        expect(text).toContain('Hola, Ana. Te escribimos por Eva.');
        expect(text).toContain('de los valores pendientes de Eva, con su propio ahorro');
        expect(text).toContain('Todavía tiene valores pendientes por *$5.00*.');
    });

    it('a quien puso el ahorro: cuánto se tomó, para quién y que baja su cierre', () => {
        const text = buildSavingsPaymentPayerMessage({ firstName: 'Luis', groupName: 'Grupo 2026', memberName: 'Pérez López - Ana María', amount: 210.5 });
        expect(text).toContain('se tomaron *$210.50* de tu ahorro para pagar valores pendientes de *Pérez López - Ana María*');
        expect(text).toContain('se descuenta de lo que se te devuelve en el cierre del año');
    });

    it('descuento del fondo del cierre: al dueño, cuánto, de quién y cuánto le queda', () => {
        const forOther = buildCloseoutFundDebitMessage({ firstName: 'Ana', groupName: 'Grupo 2026', amount: 39.79, items: items.slice(2), forName: 'Mora Díaz - Luis Alberto', remaining: 120 });
        expect(forOther).toContain('*SOMA · Descuento de tu cierre*');
        expect(forOther).toContain('De lo que te corresponde en el cierre del año de *Grupo 2026* se pagaron *$39.79* en valores pendientes de *Mora Díaz - Luis Alberto*');
        expect(forOther).toContain('Te queda por recibir: *$120.00*.');
        const own = buildCloseoutFundDebitMessage({ firstName: 'Ana', groupName: 'Grupo 2026', amount: 20, items: items.slice(2), forName: null, remaining: 0 });
        expect(own).toContain('se pagaron *$20.00* en tus valores pendientes');
        expect(own).toContain('Con esto se usó todo lo que te correspondía en el cierre.');
    });

    it('a quien le pagaron con el fondo de otra persona', () => {
        const text = buildSavingsPaymentMemberMessage({ firstName: 'Luis', groupName: 'Grupo 2026', payerName: 'Pérez López - Ana María', amount: 39.79, items: items.slice(2), stillOwed: 0, fromCloseoutFund: true });
        expect(text).toContain('con lo que le toca en el cierre del año a *Pérez López - Ana María*');
    });
});
