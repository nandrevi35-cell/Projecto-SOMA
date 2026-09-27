// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReportsTab from './ReportsTab';

vi.mock('./GeneralSummaryTab', () => ({
  default: () => <div>Resumen mensual</div>,
}));
vi.mock('./InterestDistributionTab', () => ({
  default: () => <div>Contenido del reparto</div>,
}));
vi.mock('./AnnualCloseoutTab', () => ({
  default: () => <div>Contenido del cierre</div>,
}));

describe('ReportsTab annual dialogs', () => {
  it('keeps annual reports collapsed until opened and closes with Escape', async () => {
    const user = userEvent.setup();
    render(<ReportsTab groupId="group-1" cycleYear={2026} loansEnabled />);
    expect(screen.getByText('Resumen mensual')).toBeInTheDocument();
    expect(screen.queryByText('Contenido del reparto')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /repartición anual/i }));
    expect(screen.getByRole('dialog', { name: 'Repartición anual' })).toBeInTheDocument();
    expect(screen.getByText('Contenido del reparto')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /cierre anual/i }));
    expect(screen.getByRole('dialog', { name: 'Cierre anual' })).toBeInTheDocument();
    expect(screen.getByText('Contenido del cierre')).toBeInTheDocument();
  });

  it('hides the interest distribution when loans are disabled', () => {
    render(<ReportsTab groupId="group-1" cycleYear={2026} loansEnabled={false} />);
    expect(screen.queryByRole('button', { name: /repartición anual/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cierre anual/i })).toBeInTheDocument();
  });
});
