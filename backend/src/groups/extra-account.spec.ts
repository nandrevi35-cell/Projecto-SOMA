import { extraAccountNames, isExtraAccountLabel } from './extra-account';
import { memberMention, noticeGreeting } from '../messaging/message-catalog';
import { formatFullName } from '../common/member-name';

describe('cuenta adicional (docs/cuenta-adicional.md)', () => {
    const owner = { first_name: 'Ana', middle_name: 'María', second_name: 'Pérez', second_last_name: 'López' };

    it('se llama «Cuenta N de <nombres>» con los apellidos del dueño, para quedar a su lado', () => {
        const names = extraAccountNames(owner, 2);
        expect(names).toEqual({ firstName: 'Cuenta 2', middleName: 'de Ana María', lastName: 'Pérez', secondLastName: 'López' });
        expect(formatFullName({ first_name: names.firstName, middle_name: names.middleName, second_name: names.lastName, second_last_name: names.secondLastName }))
            .toBe('Pérez López - Cuenta 2 de Ana María');
        expect(extraAccountNames({ ...owner, middle_name: null }, 3).middleName).toBe('de Ana');
    });

    it('en los avisos que lee el dueño se nombra «tu cuenta 2»', () => {
        expect(isExtraAccountLabel('Cuenta 2')).toBe(true);
        expect(isExtraAccountLabel('Cuentas')).toBe(false);
        expect(memberMention('Cuenta 2')).toBe('tu cuenta 2');
        expect(memberMention('Eva')).toBe('Eva');
        expect(noticeGreeting({ firstName: 'Cuenta 2', recipientName: 'Ana' })).toBe('Hola, Ana. Te escribimos por tu cuenta 2.');
    });
});
