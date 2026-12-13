import { describe, expect, it } from 'vitest';
import { apiErrorMessage, loanRequestApprovalPayload, loanRequestPayload, loanRequestRejectionPayload, registrationPayload, userUpdatePayload, voluntarySavingsPayload, liquiditySavingsPaymentPayload } from './apiPayloads';
import { showsVoluntarySavings } from '@/components/admin/groups/[slug]/member-payment/ToVoluntarySavingsButton';

describe('cuerpos para DTOs estrictos', () => {
    it('el registro envía solo los campos de RegisterDto (sin "celular")', () => {
        const form = { first_name: 'Ana', middle_name: '', last_name: 'Vera', second_last_name: '', cedula: '0912345678',
            fechaNacimiento: '1990-01-01', sexo: 'F', telefono: '0999999999', email: 'a@b.ec', password: 'abcdefgh' };
        expect(Object.keys(registrationPayload({ ...form, celular: 'x' } as typeof form)).sort()).toEqual(Object.keys(form).sort());
    });

    it('editar un usuario no manda id, created_at ni group_names', () => {
        const row = { id: 'u1', first_name: 'Ana', last_name: 'Vera', cedula: '0912345678', email: 'a@b.ec', telefono: '0999999999',
            fecha_nacimiento: '1990-01-01T05:00:00.000Z', sexo: 'F' as const, whatsapp_verified: true, is_active: true, created_at: 'x', group_names: ['G'] };
        const payload = userUpdatePayload(row);
        expect(Object.keys(payload).sort()).toEqual(['cedula', 'email', 'fecha_nacimiento', 'first_name', 'last_name', 'middle_name', 'second_last_name', 'sexo', 'telefono']);
        expect(payload.fecha_nacimiento).toBe('1990-01-01');
    });

    it('convierte los errores de validación en texto legible', () => {
        expect(apiErrorMessage({ message: ['a', 'b'] }, 'x')).toBe('a. b');
        expect(apiErrorMessage({ message: 'Cédula duplicada' }, 'x')).toBe('Cédula duplicada');
        expect(apiErrorMessage(null, 'Error')).toBe('Error');
    });
});

describe('solicitudes de préstamo', () => {
    it('la solicitud del socio solo lleva los campos del DTO (nunca userId)', () => {
        const body = loanRequestPayload({ groupId: 'g1', amount: '150.50', termMonths: '3', reason: '  ', ...({ userId: 'u1' } as object) });
        expect(body).toEqual({ groupId: 'g1', amount: 150.5, termMonths: 3 });
        expect(loanRequestPayload({ groupId: 'g1', amount: 10, termMonths: 1, reason: ' Techo ' })).toEqual({ groupId: 'g1', amount: 10, termMonths: 1, reason: 'Techo' });
    });

    it('aprobar sin cambios manda un cuerpo vacío; con cambios, solo lo que cambió', () => {
        const request = { amount: 300, term_months: 3 };
        expect(loanRequestApprovalPayload(request, { amount: '300', termMonths: '3', note: '' })).toEqual({});
        expect(loanRequestApprovalPayload(request, { amount: 200, termMonths: 3, note: ' Disponible ' })).toEqual({ amount: 200, note: 'Disponible' });
        expect(loanRequestApprovalPayload(request, { amount: 300, termMonths: 2 })).toEqual({ termMonths: 2 });
    });

    it('rechazar manda el motivo sin espacios sobrantes', () => {
        expect(loanRequestRejectionPayload({ reason: '  Sin fondos ' })).toEqual({ reason: 'Sin fondos' });
    });

    it('ahorro de diciembre: solo los campos de RegisterVoluntarySavingsDto', () => {
        expect(voluntarySavingsPayload({ userId: ' u1 ', amount: '20.5', paidAt: '2026-12-09T17:00:00.000Z', intakeId: 'i1', transactionId: '', extra: 'x' } as never))
            .toEqual({ userId: 'u1', amount: 20.5, paidAt: '2026-12-09T17:00:00.000Z', intakeId: 'i1' });
    });
});

describe('botón de ahorro de diciembre', () => {
    const skip = { fees: { enabled: true, skipDecember: true } };
    it('solo en grupos sin cuota de diciembre y con un pago de diciembre', () => {
        expect(showsVoluntarySavings(skip, '2026-12-09')).toBe(true);
        expect(showsVoluntarySavings(skip, '2026-11-30')).toBe(false);
        expect(showsVoluntarySavings({ fees: { enabled: true, skipDecember: false } }, '2026-12-09')).toBe(false);
        expect(showsVoluntarySavings(null, '2026-12-09')).toBe(false);
    });
});

describe('egreso pagado con ahorro', () => {
    it('manda solo los campos de PayLiquidityWithSavingsDto; sin monto paga todo', () => {
        expect(liquiditySavingsPaymentPayload({ movementIds: ['m1', 3, 'm2'], userId: ' u1 ', amount: '90', extra: 'x' } as never))
            .toEqual({ movementIds: ['m1', 'm2'], userId: 'u1', amount: 90 });
        expect(liquiditySavingsPaymentPayload({ movementIds: ['m1'], userId: 'u1', amount: '' })).toEqual({ movementIds: ['m1'], userId: 'u1' });
    });
});
