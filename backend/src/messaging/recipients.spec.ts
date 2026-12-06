import { buildLoanPlanMessage } from '../loans/loan-message-builder';
import { greetingFields, groupByPhone, joinNames, noticeRoutes, phoneKey, readerForPhone, recipientsFromRow, type ContactRow } from './recipients';

const row = (over: Partial<ContactRow>): ContactRow => ({
    user_id: 'eva', first_name: 'Eva', is_soma: false, telefono: '0991111111', notification_mode: 'own',
    head_id: 'ana', head_first_name: 'Ana', head_telefono: '0992222222', ...over,
});

describe('a quién le llega cada aviso', () => {
    it('sigue notification_mode como los recordatorios', () => {
        expect(noticeRoutes({ mode: 'own', own: '0991', head: '0992' })).toEqual(['own']);
        expect(noticeRoutes({ mode: 'head_only', own: '0991', head: '0992' })).toEqual(['head']);
        expect(noticeRoutes({ mode: 'both', own: '0991', head: '0992' })).toEqual(['own', 'head']);
        expect(noticeRoutes({ mode: 'head_only', own: '0991', head: null })).toEqual(['own']);
        expect(noticeRoutes({ mode: null, own: null, head: null })).toEqual([]);
    });

    it('un número compartido con el jefe recibe un solo mensaje, aunque esté escrito distinto', () => {
        expect(phoneKey('0992222222')).toBe(phoneKey('+593 99 222 2222'));
        expect(noticeRoutes({ mode: 'head_only', own: '0992222222', head: '+593992222222' })).toEqual(['head']);
        expect(noticeRoutes({ mode: 'both', own: '0992222222', head: '593992222222' })).toEqual(['own']);
    });

    it('SOMA siempre a su responsable, que se lee como tal', () => {
        const [soma] = recipientsFromRow(row({ user_id: 'soma', first_name: 'SOMA', is_soma: true, telefono: null, notification_mode: 'head_only' }));
        expect(soma).toMatchObject({ route: 'head', phone: '0992222222', recipientFirstName: 'Ana', isSoma: true });
        expect(greetingFields(soma)).toEqual({ firstName: 'SOMA', recipientName: 'Ana', isSoma: true });
    });

    it('el mensaje al jefe lo saluda a él y dice por quién le escribe', () => {
        const [toHead] = recipientsFromRow(row({ notification_mode: 'head_only' }));
        const text = buildLoanPlanMessage({
            ...greetingFields(toHead), amount: 100, interestRate: 5, termMonths: 1,
            installments: [{ period: '2027-02', capital: 100, interest: 5, dueDate: '2027-02-13T04:59:59.999Z' }],
        });
        expect(text).toContain('Hola, Ana. Te escribimos por Eva. Su préstamo quedó registrado.');
        const [own] = recipientsFromRow(row({}));
        expect(greetingFields(own)).toEqual({ firstName: 'Eva', recipientName: null, isSoma: false });
    });

    it('agrupa por teléfono con lo del dueño del número primero', () => {
        const ana = recipientsFromRow(row({ user_id: 'ana', first_name: 'Ana', telefono: '0992222222', head_id: null, head_telefono: null }));
        const eva = recipientsFromRow(row({ notification_mode: 'head_only' }));
        const luis = recipientsFromRow(row({ user_id: 'luis', first_name: 'Luis', telefono: '0993333333', notification_mode: 'own' }));
        const batches = groupByPhone([...eva, ...ana, ...luis].map((reader) => ({ reader })));
        expect(batches.map((b) => [b.phone, b.recipientFirstName, b.items.map((i) => i.reader.userId)])).toEqual([
            ['0992222222', 'Ana', ['ana', 'eva']],
            ['0993333333', 'Luis', ['luis']],
        ]);
        expect(joinNames(['Eva', 'Luis', 'SOMA'])).toBe('Eva, Luis y SOMA');
    });

    it('una corrección saluda a quien recibió el mensaje original', () => {
        const readers = recipientsFromRow(row({ notification_mode: 'both' }));
        expect(readerForPhone(readers, '593992222222')).toEqual({ recipientName: 'Ana', isSoma: false });
        expect(readerForPhone(readers, '0991111111')).toEqual({ recipientName: null, isSoma: false });
    });
});
