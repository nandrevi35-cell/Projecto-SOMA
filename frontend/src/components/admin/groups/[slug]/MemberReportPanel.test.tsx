// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MemberReportPanel from './MemberReportPanel';
import type { Member } from '@/app/admin/groups/[slug]/types';

afterEach(() => vi.unstubAllGlobals());

describe('member financial report', () => {
  it('shows granted principal and the member values from annual distribution and frozen closeout', async () => {
    const fetchMock = vi.fn((input: string) => Promise.resolve({
      ok: true,
      json: async () => input.includes('/distribution/') ? {
        current: { distribution: [{ userId: 'm1', interestGenerated: 30, interestPending: 10, payout: 12 }] },
        future: { distribution: [{ userId: 'm1', interestGenerated: 30, interestPending: 10, payout: 18 }] },
      } : input.includes('/closeout/') ? {
        status: 'frozen', members: [{ userId: 'm1', interestRefund: 12 }],
        payouts: [{ userId: 'm1', interestAmount: 4, reversedAt: null }],
      } : {
        charges: [], payments: [], transfers: [],
        loans: [{ id: 'loan', amount: '200', original_amount: '200', interest_rate: '5', term_months: 4, status: 'active', effective_status: 'active', created_at: '2026-01-01', notes: null }],
      },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const member = { id: 'm1', first_name: 'Daniel', last_name: 'Caicedo', status: 'active', is_active: true } as Member;
    render(<MemberReportPanel groupId="g1" member={member} cycleYear={2026} />);
    expect(await screen.findByText('Capital de préstamos')).toBeInTheDocument();
    expect(await screen.findByText('Interés aprobado en cierre')).toBeInTheDocument();
    expect(screen.getByText('Ya entregado:').parentElement).toHaveTextContent('$4,00');
    expect(screen.getByText('Por entregar:').parentElement).toHaveTextContent('$8,00');
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/charges/group/g1/distribution/2026', expect.anything());
  });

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
        { id: 'fine-1', type: 'fine', amount: '6.50', paid_amount: '6.50', fine_amount: '0', status: 'paid', period: '2026-08', due_date: '2026-08-24', paid_at: '2026-09-03', created_at: '2026-08-25', notes: 'Multa congelada', loan_id: null, source_charge_id: 'interest-1', source_type: 'loan_interest', source_period: '2026-08', source_amount: '10', source_due_date: '2026-08-17', source_notes: 'Interés 3/4 - Préstamo ddb8e87d-00b3-4bdc-8222-a9118ac609c0' },
        { id: 'fee-1', type: 'fee', amount: '20', paid_amount: '25.50', fine_amount: '5.50', status: 'paid', period: '2026-05', due_date: '2026-05-15', paid_at: '2026-05-22', created_at: '2026-05-01', notes: null, loan_id: null },
      ],
      payments: [
        { id: 'pay-fine', charge_id: 'fine-1', amount: '6.50', fine_amount: '0', voucher_id: 'v1', paid_at: '2026-09-03', transaction_id: 'FINE-1', bank_name: 'Banco Uno', voucher_amount: '6.50', voucher_url: 'https://example.com/fine.png' },
        { id: 'pay-fee', charge_id: 'fee-1', amount: '25.50', fine_amount: '5.50', voucher_id: 'v2', paid_at: '2026-05-22', transaction_id: 'FEE-1', bank_name: 'Banco Dos', voucher_amount: '25.50', voucher_url: 'https://example.com/fee.png' },
      ],
      transfers: [], loans: [],
    }) }));
    const member = { id: 'm1', first_name: 'Daniel', last_name: 'Caicedo', status: 'active', is_active: true } as Member;
    render(<MemberReportPanel groupId="g1" member={member} groupConfig={{ fees: { fineType: 'fixed', fineAmount: 5.5 }, loans: { fineType: 'fixed', fineAmount: 6.5 } }} />);
    await screen.findByText('Cuota de ahorro');
    await userEvent.click(screen.getByRole('tab', { name: 'Multas' }));

    const standalone = screen.getByRole('button', { name: /Multa por interés de préstamo · \$6,50/ });
    expect(standalone.textContent).toMatch(/^Multa por interés de préstamo · \$6,50/);
    await userEvent.click(standalone);
    expect(screen.getByRole('dialog', { name: 'Interés de préstamo' })).toBeInTheDocument();
    expect(screen.getByText('Cuota 3 de 4 del préstamo')).toBeInTheDocument();
    expect(screen.queryByText(/ddb8e87d/)).not.toBeInTheDocument();
    expect(screen.getByText('7 días')).toBeInTheDocument();
    expect(screen.getByText('Monto fijo configurado: $6,50 = $6,50')).toBeInTheDocument();
    expect(screen.getByText('Origen parcial')).toBeInTheDocument();
    expect(screen.getByText('Estimado · regla actual')).toBeInTheDocument();
    expect(screen.queryByText(/El sistema anterior no guardó/)).not.toBeInTheDocument();
    expect(screen.getByText(/Referencia FINE-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver comprobante' }));
    expect(screen.getByAltText('Comprobante completo')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar comprobante' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar detalle de multa' }));

    await userEvent.click(screen.getByRole('button', { name: /\$5,50.*Comprobante.*Cuota de ahorro/ }));
    expect(screen.getByText('7 días')).toBeInTheDocument();
    expect(screen.getByText('Monto fijo configurado: $5,50 = $5,50')).toBeInTheDocument();
    expect(screen.getByText('Banco Dos')).toBeInTheDocument();
    expect(screen.getByText('Referencia FEE-1')).toBeInTheDocument();
    expect(screen.queryByText('25/05/2026')).not.toBeInTheDocument();
    expect(screen.getByText('22/05/2026')).toBeInTheDocument();
  });
});
