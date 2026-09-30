// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import GeneralSummaryTab from './GeneralSummaryTab';

vi.mock('./LiquidityDetailModal', () => ({ default: () => null }));
vi.mock('./InterestAdjustmentsModal', () => ({ default: () => null }));

afterEach(() => vi.unstubAllGlobals());

function metrics(collected: { type: string; total: string; total_fines: string }[] = []) {
  return { collected: collected.map(row => ({ ...row, total_collected: row.total })), settled: [], projected: [], yearlyBreakdown: collected, yearlySettled: [], yearlyBilled: [], global: { monthlyDisbursed: 0, remainingBalance: 0, monthlyLiquidityNet: 0 } };
}

describe('summary of newly configured groups', () => {
  it('shows configured modules and hides empty disabled ones', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => metrics() }));
    render(<GeneralSummaryTab groupId="new-group" cycleYear={2027} groupConfig={{ fees: { enabled: true } }} />);
    expect(await screen.findByText('Previsto este mes: $0,00')).toBeInTheDocument();
    expect(screen.queryByText('Capital Préstamos')).not.toBeInTheDocument();
    expect(screen.queryByText('Agasajos')).not.toBeInTheDocument();
    expect(screen.queryByText('Gastos Admin')).not.toBeInTheDocument();
  });
  it('keeps historical charges visible after disabling their module', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => metrics([{ type: 'loan_interest', total: '19.50', total_fines: '0' }]) }));
    render(<GeneralSummaryTab groupId="existing-group" cycleYear={2027} groupConfig={{ loans: { enabled: false } }} />);
    expect(await screen.findByText('Interés Préstamos')).toBeInTheDocument();
    expect(screen.getByText('Intereses')).toBeInTheDocument();
  });
});
