import { describe, expect, it } from 'vitest';
import { birthDateText, initialsOf, isAvatarId, namesText, nicknameProblem, pendingRequest, phoneText, requestValueText, sexoText } from './profile';
import { greetingOf } from './loginResponse';

describe('perfil del socio', () => {
    it('el saludo usa el apodo tal cual, o el primer nombre bien escrito', () => {
        expect(greetingOf({ first_name: 'NIXON JOSUÉ', nickname: null })).toBe('Nixon');
        expect(greetingOf({ first_name: 'Nixon', nickname: ' Nixo J ' })).toBe('Nixo J');
        expect(greetingOf(null)).toBe('');
    });

    it('fechas, sexo y nombres en palabras', () => {
        expect(birthDateText('1990-03-12')).toBe('12 de marzo de 1990');
        expect(birthDateText(null)).toBe('Sin registrar');
        expect(sexoText('F')).toBe('Mujer');
        expect(namesText({ first_name: 'Ana', middle_name: 'Lucía', last_name: 'Ruiz', second_last_name: null })).toBe('Ruiz - Ana Lucía');
        expect(requestValueText('cedula', { cedula: '0102030405' })).toBe('0102030405');
    });

    it('apodo, avatar, iniciales y teléfono', () => {
        expect(nicknameProblem('  ')).toBeNull();
        expect(nicknameProblem('*Jefe*')).toMatch(/letras/);
        expect(nicknameProblem('a'.repeat(31))).toMatch(/30/);
        expect(isAvatarId('buho')).toBe(true);
        expect(isAvatarId('x')).toBe(false);
        expect(initialsOf({ first_name: 'ana', last_name: 'ruiz' })).toBe('AR');
        expect(phoneText('0991234567')).toBe('09••••4567');
    });

    it('la solicitud pendiente de un dato', () => {
        const requests = [
            { id: '1', field: 'sexo' as const, status: 'approved' as const },
            { id: '2', field: 'sexo' as const, status: 'pending' as const },
        ];
        expect(pendingRequest({ requests } as never, 'sexo')?.id).toBe('2');
        expect(pendingRequest({ requests } as never, 'cedula')).toBeNull();
    });
});

describe('perfil para la app', () => {
    const base: import('./profile').MemberProfile = {
        id: 'u1', names: { first_name: 'Ana', middle_name: null, last_name: 'Ruiz', second_last_name: 'Paz' }, fullName: 'Ruiz Paz - Ana',
        greetingName: 'Anita', nickname: 'Anita', avatar: 'buho', cedula: '0102030405', email: null, telefono: '0991234567',
        fechaNacimiento: '1990-03-12', sexo: 'F' as const, whatsappVerified: true, passwordSet: true, memberSince: '2026-01-15T12:00:00Z',
        pendingPhone: null,
        requests: [
            { id: 'r1', field: 'sexo' as const, currentValue: { sexo: 'F' }, requestedValue: { sexo: 'M' }, note: null, status: 'pending' as const, resolutionNote: null, resolvedAt: null, createdAt: '2026-12-01T00:00:00Z' },
            { id: 'r2', field: 'cedula' as const, currentValue: null, requestedValue: { cedula: '0102030406' }, note: null, status: 'rejected' as const, resolutionNote: 'No coincide', resolvedAt: '2026-12-02T00:00:00Z', createdAt: '2026-12-01T00:00:00Z' },
        ],
    };
    it('cada dato en palabras, con su solicitud pendiente y el historial', async () => {
        const { buildMobileProfileView } = await import('./profile');
        const view = buildMobileProfileView(base);
        expect(view.greeting).toBe('Anita');
        expect(view.since).toBe('En SOMA desde enero de 2026');
        expect(view.rows.find((r) => r.key === 'sexo')).toMatchObject({ value: 'Mujer', action: 'Pedir cambio', pending: { id: 'r1', text: 'En revisión: pediste «Hombre».' } });
        expect(view.rows.find((r) => r.key === 'nombres')?.value).toBe('Ruiz Paz - Ana');
        expect(view.rows.find((r) => r.key === 'telefono')).toMatchObject({ value: '09••••4567', badge: 'Verificado', action: 'Cambiar' });
        expect(view.history).toEqual([{ id: 'r2', status: 'rejected', statusText: 'No aprobado', text: 'Cédula: 0102030406', note: 'No coincide' }]);
        expect(view.editValues.fecha_nacimiento).toBe('1990-03-12');
    });
});
