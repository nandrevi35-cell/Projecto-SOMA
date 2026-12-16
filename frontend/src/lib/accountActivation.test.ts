import { describe, it, expect } from 'vitest';
import { onlyDigits, passwordChecks, passwordReady } from './accountActivation';

describe('contraseña nueva', () => {
    it('solo deja escribir dígitos y corta al largo permitido', () => {
        expect(onlyDigits('17a12-34 5678999', 10)).toBe('1712345678');
        expect(onlyDigits('48 29 13 7', 6)).toBe('482913');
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
});
