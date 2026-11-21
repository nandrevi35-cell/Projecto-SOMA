import { describe, expect, it } from 'vitest';
import { apiErrorMessage, registrationPayload, userUpdatePayload } from './apiPayloads';

describe('cuerpos para DTOs estrictos', () => {
    it('el registro envía solo los campos de RegisterDto (sin "celular")', () => {
        const form = { first_name: 'Ana', middle_name: '', last_name: 'Vera', second_last_name: '', cedula: '0912345678',
            fechaNacimiento: '1990-01-01', telefono: '0999999999', email: 'a@b.ec', password: 'abcdefgh' };
        expect(Object.keys(registrationPayload({ ...form, celular: 'x' } as typeof form)).sort()).toEqual(Object.keys(form).sort());
    });

    it('editar un usuario no manda id, created_at ni group_names', () => {
        const row = { id: 'u1', first_name: 'Ana', last_name: 'Vera', cedula: '0912345678', email: 'a@b.ec', telefono: '0999999999',
            fecha_nacimiento: '1990-01-01T05:00:00.000Z', whatsapp_verified: true, is_active: true, created_at: 'x', group_names: ['G'] };
        const payload = userUpdatePayload(row);
        expect(Object.keys(payload).sort()).toEqual(['cedula', 'email', 'fecha_nacimiento', 'first_name', 'last_name', 'middle_name', 'second_last_name', 'telefono']);
        expect(payload.fecha_nacimiento).toBe('1990-01-01');
    });

    it('convierte los errores de validación en texto legible', () => {
        expect(apiErrorMessage({ message: ['a', 'b'] }, 'x')).toBe('a. b');
        expect(apiErrorMessage({ message: 'Cédula duplicada' }, 'x')).toBe('Cédula duplicada');
        expect(apiErrorMessage(null, 'Error')).toBe('Error');
    });
});
