import {
    attemptsLeft, cleanDeviceName, deviceSecretMatches, hashDeviceSecret, hashLinkCode, linkCodeMatches, phoneHint, pinProblem,
} from './device-link';
import { buildAccessMessage } from '../messaging/message-catalog';

describe('vincular la app — reglas puras', () => {
    const before = process.env.JWT_SECRET;
    beforeAll(() => { process.env.JWT_SECRET = 'clave-de-prueba-larga'; });
    afterAll(() => { process.env.JWT_SECRET = before; });

    it('el código vale solo para su desafío y nunca se guarda en claro', () => {
        const stored = hashLinkCode('a', '123456');
        expect(stored).not.toContain('123456');
        expect(linkCodeMatches('a', stored, '123456')).toBe(true);
        expect(linkCodeMatches('b', stored, '123456')).toBe(false);
        expect(linkCodeMatches('a', stored, '123457')).toBe(false);
        expect(linkCodeMatches('a', stored, 123456)).toBe(false);
        expect(linkCodeMatches('a', stored, '12345')).toBe(false);
    });

    it('el secreto del celular se compara por su hash', () => {
        const secret = 'x'.repeat(43);
        const stored = hashDeviceSecret(secret);
        expect(deviceSecretMatches(stored, secret)).toBe(true);
        expect(deviceSecretMatches(stored, 'y'.repeat(43))).toBe(false);
        expect(deviceSecretMatches(stored, 'corto')).toBe(false);
        expect(deviceSecretMatches(stored, undefined)).toBe(false);
    });

    it('rechaza PIN repetidos o en escalera', () => {
        expect(pinProblem('482915')).toBeNull();
        expect(pinProblem('111111')).toMatch(/repetir/);
        expect(pinProblem('123456')).toMatch(/escalera/);
        expect(pinProblem('987654')).toMatch(/escalera/);
        expect(pinProblem('12345')).toMatch(/6 números/);
        expect(pinProblem('12a456')).toMatch(/6 números/);
    });

    it('muestra 2 dígitos del número, limpia el nombre del celular y cuenta intentos', () => {
        expect(phoneHint('0987654321')).toBe('21');
        expect(cleanDeviceName('  Redmi\nNote   13 ')).toBe('Redmi Note 13');
        expect(cleanDeviceName('')).toBeNull();
        expect(cleanDeviceName('a'.repeat(90))).toHaveLength(60);
        expect(attemptsLeft(2)).toBe(3);
        expect(attemptsLeft(9)).toBe(0);
    });

    it('el WhatsApp con el código no lleva texto de quien lo pide', () => {
        const text = buildAccessMessage('device_link', { firstName: 'Ana', otp: '482915' });
        expect(text).toContain('*482915*');
        expect(text).toContain('Hola, Ana.');
        expect(text).toContain('10 minutos');
        expect(buildAccessMessage('device_link', { firstName: '', otp: '482915' })).toContain('Hola.');
        expect(() => buildAccessMessage('device_link', { firstName: 'Ana', otp: '12' })).toThrow();
    });
});
