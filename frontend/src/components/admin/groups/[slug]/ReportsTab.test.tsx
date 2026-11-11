// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReportsTab from './ReportsTab';

vi.mock('./GeneralSummaryTab', () => ({
  default: () => <div>Resumen mensual</div>,
}));
vi.mock('./AnnualCloseoutTab', () => ({
  default: ({ showInterest }: { showInterest?: boolean }) => <div>Contenido del cierre{showInterest ? ' con reparto' : ' sin reparto'}</div>,
}));

describe('ReportsTab annual dialog', () => {
  it('keeps the cycle closeout collapsed until opened and closes with Escape', async () => {
    const user = userEvent.setup();
    render(<ReportsTab groupId="group-1" cycleYear={2026} loansEnabled />);
    expect(screen.getByText('Resumen mensual')).toBeInTheDocument();
    expect(screen.queryByText(/Contenido del cierre/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /cierre del ciclo/i }));
    expect(screen.getByRole('dialog', { name: 'Cierre del ciclo 2026' })).toBeInTheDocument();
    expect(screen.getByText('Contenido del cierre con reparto')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('leaves out the interest distribution when loans are disabled', async () => {
    const user = userEvent.setup();
    render(<ReportsTab groupId="group-1" cycleYear={2026} loansEnabled={false} />);
    await user.click(screen.getByRole('button', { name: /cierre del ciclo/i }));
    expect(screen.getByText('Contenido del cierre sin reparto')).toBeInTheDocument();
  });
});
