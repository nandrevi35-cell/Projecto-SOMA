// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MemberReportPanel from './MemberReportPanel';
import type { Member } from '@/app/admin/groups/[slug]/types';

afterEach(() => vi.unstubAllGlobals());

describe('member financial report', () => {
  it('shows the actual group join date, voucher date and loan state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      charges: [{ id: 'fee', type: 'fee', amount: '20', paid_amount: '22', fine_amount: '2', status: 'paid', period: '2026-09', due_date: '2026-09-15T00:00:00.000Z', paid_at: '2026-09-27T00:00:00.000Z', created_at: '2026-09-01T00:00:00.000Z', notes: null, loan_id: null }],
      payments: [{ id: 'a1', charge_id: 'fee', amount: '22', fine_amount: '2', voucher_id: 'v1', paid_at: '2026-09-27T00:00:00.000Z', transaction_id: 'REF-1', bank_name: 'Banco' }],
      transfers: [],
      loans: [{ id: 'l1', amount: '100', original_amount: '100', interest_rate: '5', term_months: 5, status: 'paid', effective_status: 'paid', created_at: '2026-01-01T00:00:00.000Z', notes: null }],
    }) }));
    const member = { id: 'm1', first_name: 'Daniel', last_name: 'Caicedo', cedula: '123', email: 'daniel@example.com', telefono: '0999999999', status: 'active', is_active: true, created_at: '2025-01-01', joined_at: '2026-01-18T00:00:00.000Z' } as Member;
    render(<MemberReportPanel groupId="g1" member={member} />);
    expect(await screen.findByText('Cuota de ahorro')).toBeInTheDocument();
    expect(screen.getByText(/Desde 18\/01\/2026/)).toBeInTheDocument();
    expect(screen.getByText('Aplicado a cargos')).toBeInTheDocument();
    expect(screen.getByText(/Comprobantes asignados/)).toBeInTheDocument();
    expect(screen.queryByText('Comprobantes')).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('Cuota de ahorro'));
    expect(screen.getByText(/27\/09\/2026 · Comprobante/)).toBeInTheDocument();
    expect(screen.getByText(/Ref. REF-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Préstamos' }));
    expect(screen.getByText('Préstamos realizados')).toBeInTheDocument();
    expect(screen.getByText('Saldado')).toBeInTheDocument();
  });
});
