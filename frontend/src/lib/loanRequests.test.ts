import { describe, expect, it } from 'vitest';
import { LoanRequestRecord, ecShortDate, memberStatusView, wasAdjusted } from './loanRequests';

const base: LoanRequestRecord = {
    id: 'r1', amount: 300, term_months: 3, interest_rate: 5, reason: null, status: 'pending',
    approved_amount: null, approved_term_months: null, resolution_note: null, resolved_at: null, loan_id: null,
    created_at: '2026-06-10T15:00:00Z',
};

describe('estado de una solicitud para el socio', () => {
    it('aprobada tal cual vs con cambios', () => {
        const same = { ...base, status: 'approved' as const, approved_amount: 300, approved_term_months: 3, loan_id: 'l1' };
        expect(wasAdjusted(same)).toBe(false);
        expect(memberStatusView(same)).toMatchObject({ label: 'Aprobada', tone: 'emerald' });
        const changed = { ...same, approved_amount: 200 };
        expect(wasAdjusted(changed)).toBe(true);
        expect(memberStatusView(changed).label).toBe('Aprobada con cambios');
        // Los montos aprobados viven en la tarjeta del préstamo, no se repiten aquí.
        expect(memberStatusView(changed).detail).not.toContain('200');
    });

    it('rechazada muestra el motivo; si el préstamo se anuló, lo dice', () => {
        expect(memberStatusView({ ...base, status: 'rejected', resolution_note: 'Sin fondos' }).detail).toBe('Motivo: Sin fondos');
        expect(memberStatusView({ ...base, status: 'approved', approved_amount: 300, approved_term_months: 3, loan_id: null }).detail).toContain('se anuló');
    });

    it('las fechas van en hora de Ecuador', () => {
        // 02:00 UTC del 11 = 21:00 del 10 en Ecuador.
        expect(ecShortDate('2026-06-11T02:00:00Z')).toBe('10/06/2026');
    });
});
