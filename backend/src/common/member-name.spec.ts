import { formatFullName } from './member-name';

describe('nombre completo', () => {
    it('apellidos antes de nombres, sin separadores sueltos', () => {
        expect(formatFullName({ first_name: 'Nixon', middle_name: 'Josué', second_name: 'Andrade', second_last_name: 'Vélez' })).toBe('Andrade Vélez - Nixon Josué');
        expect(formatFullName({ first_name: 'Ana', last_name: 'Ponce', middle_name: ' ', second_last_name: null })).toBe('Ponce - Ana');
        expect(formatFullName({ first_name: 'SOMA' })).toBe('SOMA');
    });
});
