import { describe, expect, it } from 'vitest';
import {
    csvCell, durationLabel, filterHistory, historyCsv, historyStats, loanProgress, monthlyBars, requestTimeline,
    type HistoryRequest, type LoanInquiry,
} from './loanRequestHistory';

const base: HistoryRequest = {
    id: 'r1', user_id: 'u1', amount: 300, term_months: 3, interest_rate: 2, reason: 'Techo', status: 'pending',
    approved_amount: null, approved_term_months: null, resolution_note: null, resolved_at: null, loan_id: null,
    created_at: '2027-03-10T15:00:00Z', resolved_by: null, first_name: 'Ana', middle_name: 'María', last_name: 'Pérez',
    second_last_name: 'Loor', member_status: 'active', loan_notified_at: null, loan_total: null, loan_paid: null,
    loan_overdue: 0, loan_next_due: null, loan_installments: 0, loan_settled: 0, notices: [],
};
const req = (over: Partial<HistoryRequest>): HistoryRequest => ({ ...base, ...over });
const inquiry = (over: Partial<LoanInquiry>): LoanInquiry => ({
    id: 'i1', user_id: 'u1', outcome: 'replied', created_at: '2027-03-02T15:00:00Z', first_name: 'Ana', middle_name: null,
    last_name: 'Pérez', second_last_name: null, delivery_status: 'delivered', ...over,
});

const approved = req({
    id: 'a', status: 'approved', approved_amount: 250, approved_term_months: 2, resolved_at: '2027-03-11T15:00:00Z',
    loan_id: 'l1', loan_total: 260, loan_paid: 130, loan_overdue: 1, loan_installments: 2, loan_settled: 1,
    loan_notified_at: '2027-03-11T15:01:00Z', notices: [{ kind: 'new', status: 'delivered', at: '2027-03-10T15:01:00Z' }, { kind: 'adjusted', status: 'read', at: '2027-03-11T15:00:30Z' }],
});
const rejected = req({ id: 'b', status: 'rejected', resolved_at: '2027-03-10T18:00:00Z', resolution_note: 'Sin fondos', created_at: '2027-04-02T15:00:00Z' });
const cancelled = req({ id: 'c', status: 'cancelled', resolved_at: '2027-03-12T15:00:00Z' });

describe('historial de solicitudes', () => {
    it('cifras del ciclo', () => {
        const stats = historyStats({ requests: [approved, rejected, cancelled, req({})], inquiries: [inquiry({}), inquiry({ outcome: 'unknown_sender' }), inquiry({ outcome: 'repeated' })] });
        expect(stats).toMatchObject({ total: 4, pending: 1, approved: 1, rejected: 1, cancelled: 1, approvalRate: 0.5,
            requestedAmount: 1200, approvedAmount: 250, loansWithOverdue: 1, whatsappReplied: 1, whatsappTotal: 2 });
        // Solo cuenta la aprobada (24 h): el rechazo de prueba tiene la respuesta antes del pedido y se descarta.
        expect(stats.medianResponseHours).toBeCloseTo(24, 5);
    });

    it('duración legible', () => {
        expect(durationLabel(null)).toBe('—');
        expect(durationLabel(0.5)).toBe('menos de 1 h');
        expect(durationLabel(5)).toBe('5 h');
        expect(durationLabel(28)).toBe('1 día y 4 h');
        expect(durationLabel(24 * 5)).toBe('5 días');
    });

    it('barras por mes con el día de Ecuador', () => {
        const bars = monthlyBars({ requests: [approved, rejected, req({ created_at: '2027-04-01T03:00:00Z' })], inquiries: [inquiry({})] }, 2027);
        expect(bars).toHaveLength(12);
        expect(bars[2]).toMatchObject({ key: '2027-03', approved: 1, whatsapp: 1, total: 2 }); // 1 abr 03:00 UTC = 31 mar en Ecuador
        expect(bars[3]).toMatchObject({ rejected: 1, total: 1 });
    });

    it('filtra por estado, mes y socio sin importar tildes', () => {
        const list = [approved, rejected, cancelled];
        expect(filterHistory(list, { status: 'rejected', query: '', month: null }).map((r) => r.id)).toEqual(['b']);
        expect(filterHistory(list, { status: 'all', query: 'perez ana', month: '2027-03' }).map((r) => r.id)).toEqual(['a', 'c']);
        expect(filterHistory(list, { status: 'all', query: 'fondos', month: null }).map((r) => r.id)).toEqual(['b']);
    });

    it('avance del préstamo', () => {
        expect(loanProgress(approved)).toMatchObject({ health: 'overdue', label: '1 cuota vencida', ratio: 0.5 });
        expect(loanProgress(req({ ...approved, loan_paid: 260, loan_overdue: 0 }))).toMatchObject({ health: 'paid', ratio: 1 });
        expect(loanProgress(req({ ...approved, loan_id: null }))).toMatchObject({ health: 'voided' });
        expect(loanProgress(rejected).health).toBe('none');
    });

    it('línea de tiempo de una aprobada con cambios', () => {
        const steps = requestTimeline(approved);
        expect(steps.map((s) => s.key)).toEqual(['created', 'admin-notice', 'approved', 'adjusted-notice', 'plan', 'loan']);
        expect(steps[2].title).toContain('$250.00 a 2 meses');
        expect(steps[1].detail).toBe('entregado');
        expect(steps[5].tone).toBe('bad');
    });

    it('línea de tiempo de una pendiente y de una rechazada', () => {
        expect(requestTimeline(req({})).at(-1)?.key).toBe('waiting');
        expect(requestTimeline(rejected).at(-1)).toMatchObject({ key: 'rejected', detail: 'Motivo: Sin fondos' });
    });

    it('CSV seguro para Excel', () => {
        expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
        expect(csvCell('a, b')).toBe('"a, b"');
        const csv = historyCsv([approved]);
        expect(csv.startsWith('﻿Fecha,Socio')).toBe(true);
        expect(csv).toContain('Pérez Loor - Ana María');
        expect(csv).toContain('250.00');
    });
});
