import { describe, it, expect } from 'vitest';
import { isCodeError, isValidCode, maskedPhone, onlyDigits, passwordChecks, passwordReady } from './accountActivation';

describe('activación de cuenta', () => {
    it('solo deja escribir dígitos y corta al largo permitido', () => {
        expect(onlyDigits('17a12-34 5678999', 10)).toBe('1712345678');
        expect(onlyDigits('48 29 13 7', 6)).toBe('482913');
    });

    it('el código tiene exactamente 6 dígitos', () => {
        expect(isValidCode('482913')).toBe(true);
        expect(isValidCode('4829')).toBe(false);
        expect(isValidCode('48291a')).toBe(false);
    });

    it('la contraseña debe tener 8 caracteres, no contener la cédula y coincidir', () => {
        const cedula = '1712345678';
        expect(passwordReady('clave-segura', 'clave-segura', cedula)).toBe(true);
        expect(passwordReady('corta', 'corta', cedula)).toBe(false);
        expect(passwordReady('1712345678', '1712345678', cedula)).toBe(false);
        expect(passwordReady('x1712345678x', 'x1712345678x', cedula)).toBe(false);
        expect(passwordReady('clave-segura', 'clave-segur', cedula)).toBe(false);
        expect(passwordChecks('', '', cedula).every((c) => !c.ok)).toBe(true);
    });

    it('muestra solo los dos últimos dígitos del número', () => {
        expect(maskedPhone('35')).toBe('••••••••35');
        expect(maskedPhone(undefined)).toBe('tu WhatsApp registrado');
        expect(maskedPhone('0991234535')).toBe('tu WhatsApp registrado');
    });

    it('reconoce los errores del código para volver a ese paso', () => {
        expect(isCodeError('Código inválido.')).toBe(true);
        expect(isCodeError('El código ha expirado.')).toBe(true);
        expect(isCodeError('Demasiados intentos. Solicita un código nuevo.')).toBe(true);
        expect(isCodeError('Error de conexión')).toBe(false);
    });
});
