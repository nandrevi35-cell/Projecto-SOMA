import {
    ProfileRuleError, cleanAvatar, cleanBirthDate, cleanEmail, cleanMobile, cleanNickname, cleanRequest,
    hashPhoneCode, phoneCodeMatches, sameMobile,
} from './profile-rules';

describe('perfil: reglas puras', () => {
    beforeAll(() => { process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-de-prueba-largo'; });

    it('apodo: limpia espacios, vacío vuelve al nombre y nunca lleva formato de WhatsApp', () => {
        expect(cleanNickname('  Nixo   J ')).toBe('Nixo J');
        expect(cleanNickname('   ')).toBeNull();
        expect(cleanNickname(null)).toBeNull();
        expect(cleanNickname('María-José')).toBe('María-José');
        expect(() => cleanNickname('*Jefe*')).toThrow(ProfileRuleError);
        expect(() => cleanNickname('Ana 🌸')).toThrow(ProfileRuleError);
        expect(() => cleanNickname('a'.repeat(31))).toThrow(/hasta 30/);
    });

    it('avatar solo de la galería', () => {
        expect(cleanAvatar('buho')).toBe('buho');
        expect(cleanAvatar('')).toBeNull();
        expect(() => cleanAvatar('../x')).toThrow(ProfileRuleError);
    });

    it('correo y celular', () => {
        expect(cleanEmail(' Ana@Gmail.com ')).toBe('ana@gmail.com');
        expect(() => cleanEmail('ana@gmail')).toThrow(ProfileRuleError);
        expect(cleanMobile('0991234567')).toBe('0991234567');
        expect(cleanMobile('+593 99 123 4567')).toBe('0991234567');
        expect(() => cleanMobile('022345678')).toThrow(/09/);
        expect(sameMobile('593991234567', '0991234567')).toBe(true);
        expect(sameMobile(null, '0991234567')).toBe(false);
    });

    it('fecha de nacimiento real y no futura', () => {
        expect(cleanBirthDate('1990-02-28', '2026-12-16')).toBe('1990-02-28');
        expect(() => cleanBirthDate('1990-02-30', '2026-12-16')).toThrow(/válida/);
        expect(() => cleanBirthDate('2027-01-01', '2026-12-16')).toThrow(/posible/);
    });

    it('solicitudes: cada campo con su forma', () => {
        expect(cleanRequest('sexo', { sexo: 'F' }, '2026-12-16')).toEqual({ field: 'sexo', value: { sexo: 'F' } });
        expect(cleanRequest('cedula', { cedula: '0102-030405' }, '2026-12-16').value).toEqual({ cedula: '0102030405' });
        expect(cleanRequest('nombres', { first_name: ' Ana ', last_name: 'Ruiz', middle_name: '' }, '2026-12-16').value)
            .toEqual({ first_name: 'Ana', middle_name: null, last_name: 'Ruiz', second_last_name: null });
        expect(() => cleanRequest('telefono', {}, '2026-12-16')).toThrow(ProfileRuleError);
        expect(() => cleanRequest('nombres', { first_name: 'Ana' }, '2026-12-16')).toThrow(/primer apellido/);
    });

    it('el código vale solo para ese cambio y ese número', () => {
        const stored = hashPhoneCode('c1', '0991234567', '123456');
        expect(phoneCodeMatches('c1', '0991234567', stored, '123456')).toBe(true);
        expect(phoneCodeMatches('c1', '0991234568', stored, '123456')).toBe(false);
        expect(phoneCodeMatches('c2', '0991234567', stored, '123456')).toBe(false);
        expect(phoneCodeMatches('c1', '0991234567', stored, '12345')).toBe(false);
    });
});
