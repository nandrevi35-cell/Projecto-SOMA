// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SomaSelect from './SomaSelect';

const options = [
  { value: 'all', label: 'Todos' },
  { value: 'qualifies', label: 'Cumple' },
  { value: 'none', label: 'No cumple' },
];

describe('SomaSelect', () => {
  it('shows a styled option list and selects a value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SomaSelect label="Regla del 65 %" value="all" options={options} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /Regla del 65 %/i }));
    expect(screen.getByRole('listbox', { name: 'Regla del 65 %' })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Cumple', exact: true }));
    expect(onChange).toHaveBeenCalledWith('qualifies');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('supports keyboard navigation and Escape without changing the value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SomaSelect label="Estado" value="all" options={options} onChange={onChange} />);

    screen.getByRole('button', { name: /Estado/i }).focus();
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('qualifies');

    await user.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
