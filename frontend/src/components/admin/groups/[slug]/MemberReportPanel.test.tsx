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

  it('opens historical details for standalone and attached fines without recomputing their amounts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      charges: [
        { id: 'fine-1', type: 'fine', amount: '6.50', paid_amount: '6.50', fine_amount: '0', status: 'paid', period: '2026-08', due_date: '2026-08-24', paid_at: '2026-09-03', created_at: '2026-08-25', notes: 'Multa registrada', loan_id: null },
        { id: 'fee-1', type: 'fee', amount: '20', paid_amount: '25.50', fine_amount: '5.50', status: 'paid', period: '2026-05', due_date: '2026-05-15', paid_at: '2026-05-22', created_at: '2026-05-01', notes: null, loan_id: null },
      ],
      payments: [
        { id: 'pay-fine', charge_id: 'fine-1', amount: '6.50', fine_amount: '0', voucher_id: 'v1', paid_at: '2026-09-03', transaction_id: 'FINE-1', bank_name: 'Banco Uno', voucher_amount: '6.50', voucher_url: 'https://example.com/fine.png' },
        { id: 'pay-fee', charge_id: 'fee-1', amount: '25.50', fine_amount: '5.50', voucher_id: 'v2', paid_at: '2026-05-22', transaction_id: 'FEE-1', bank_name: 'Banco Dos', voucher_amount: '25.50', voucher_url: 'https://example.com/fee.png' },
      ],
      transfers: [], loans: [],
    }) }));
    const member = { id: 'm1', first_name: 'Daniel', last_name: 'Caicedo', status: 'active', is_active: true } as Member;
    render(<MemberReportPanel groupId="g1" member={member} />);
    await screen.findByText('Cuota de ahorro');
    await userEvent.click(screen.getByRole('tab', { name: 'Multas' }));

    const standalone = screen.getByRole('button', { name: /Multa · \$6,50/ });
    expect(standalone.textContent).toMatch(/^Multa · \$6,50/);
    await userEvent.click(standalone);
    expect(screen.getByRole('dialog', { name: 'Detalle de multa' })).toBeInTheDocument();
    expect(screen.getByText('Cargo de multa independiente')).toBeInTheDocument();
    expect(screen.getByText(/Ref. FINE-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver comprobante' }));
    expect(screen.getByAltText('Comprobante completo')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar comprobante' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar detalle de multa' }));

    await userEvent.click(screen.getByRole('button', { name: /\$5,50.*Comprobante.*Cuota de ahorro/ }));
    expect(screen.getByText('Multa incluida en otro cargo')).toBeInTheDocument();
    expect(screen.getByText('Banco Dos')).toBeInTheDocument();
    expect(screen.getByText('FEE-1')).toBeInTheDocument();
    expect(screen.queryByText('25/05/2026')).not.toBeInTheDocument();
    expect(screen.getByText('22/05/2026')).toBeInTheDocument();
  });
});
