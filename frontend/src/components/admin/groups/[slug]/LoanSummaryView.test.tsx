// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LoanSummaryView, { loanHasPayments } from './LoanSummaryView';
import type { Fee } from '@/app/admin/groups/[slug]/types';

const LOAN_ID = '11111111-2222-3333-4444-555555555555';
const loan = { id: LOAN_ID, user_id: 'm1', status: 'active', amount: '505.50', original_amount: '505.50', interest_rate: '5', term_months: 1, created_at: '2026-11-16' };
const member = { id: 'm1', first_name: 'Jonathan', last_name: 'Andrade' };
const installment = (type: string, paid = '0', extra: Partial<Fee> = {}): Fee => ({
    id: `${type}-1`, user_id: 'm1', amount: type === 'loan_capital' ? '505.50' : '25.28', paid_amount: paid,
    type, status: Number(paid) > 0 ? 'partial' : 'pending', period: '2026-12', due_date: '2026-12-16T04:59:59Z',
    notes: `Capital 1/1 - Préstamo ${LOAN_ID}`, loan_id: LOAN_ID, vouchers: [], ...extra,
});

const renderView = (fees: Fee[], onDelete = vi.fn()) => {
    render(<LoanSummaryView loans={[loan]} fees={fees} members={[member]} currentTime={new Date('2026-11-16T15:00:00Z')}
        onSelectMember={vi.fn()} onRestructure={vi.fn()} onDelete={onDelete} />);
    return onDelete;
};

describe('borrar un préstamo desde el resumen de préstamos', () => {
    it('un préstamo recién creado, sin pagos, muestra el botón y lo envía a confirmar', async () => {
        const onDelete = renderView([installment('loan_capital'), installment('loan_interest')]);
        await userEvent.setup().click(screen.getByRole('button', { name: 'Eliminar préstamo' }));
        expect(onDelete).toHaveBeenCalledWith({ id: LOAN_ID, memberName: expect.any(String), amount: 505.5 });
    });

    it('con cualquier pago no hay botón de borrar (se usa Reestructurar)', () => {
        renderView([installment('loan_capital'), installment('loan_interest', '5.00')]);
        expect(screen.queryByRole('button', { name: 'Eliminar préstamo' })).toBeNull();
        expect(screen.getByTitle('Reestructurar préstamo')).toBeTruthy();
    });

    it('loanHasPayments cuenta el dinero cobrado y los comprobantes, solo del préstamo indicado', () => {
        expect(loanHasPayments(LOAN_ID, [installment('loan_capital')])).toBe(false);
        expect(loanHasPayments(LOAN_ID, [installment('loan_capital', '0.01')])).toBe(true);
        expect(loanHasPayments(LOAN_ID, [installment('loan_capital', '0', { vouchers: [{ id: 'v1', amount: 0 }] })])).toBe(true);
        expect(loanHasPayments(LOAN_ID, [installment('loan_capital', '50', { loan_id: 'otro', notes: 'Capital 1/1 - Préstamo otro' })])).toBe(false);
    });
});
