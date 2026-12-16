// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SomaDialogHost, somaAlert, somaConfirm, somaPrompt } from './SomaDialog';

describe('SomaDialog (en lugar de confirm/alert/prompt del navegador)', () => {
  it('confirmar responde true y cancelar false', async () => {
    const user = userEvent.setup();
    render(<SomaDialogHost />);
    let answer: Promise<boolean>;
    act(() => { answer = somaConfirm({ title: '¿Quitar el parentesco?', message: 'Entre Ana y Luis.', confirmText: 'Sí, quitarlo', danger: true }); });
    expect(screen.getByRole('alertdialog', { name: '¿Quitar el parentesco?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sí, quitarlo' }));
    await expect(answer!).resolves.toBe(true);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    act(() => { answer = somaConfirm({ title: '¿Seguro?' }); });
    await user.click(screen.getByRole('button', { name: 'No, volver' }));
    await expect(answer!).resolves.toBe(false);
  });

  it('Escape cancela y el aviso solo tiene «Entendido»', async () => {
    const user = userEvent.setup();
    render(<SomaDialogHost />);
    let answer: Promise<boolean>;
    act(() => { answer = somaConfirm({ title: '¿Seguro?' }); });
    await user.keyboard('{Escape}');
    await expect(answer!).resolves.toBe(false);

    let done: Promise<void>;
    act(() => { done = somaAlert({ title: 'Faltó un aval' }); });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Entendido' }));
    await expect(done!).resolves.toBeUndefined();
  });

  it('pedir un motivo devuelve el texto sin espacios y no deja aceptar vacío', async () => {
    const user = userEvent.setup();
    render(<SomaDialogHost />);
    let reason: Promise<string | null>;
    act(() => { reason = somaPrompt({ title: '¿Anular esta venta?', label: '¿Por qué se anula?', confirmText: 'Anular venta' }); });
    expect(screen.getByRole('button', { name: 'Anular venta' })).toBeDisabled();
    await user.type(screen.getByLabelText('¿Por qué se anula?'), '  vendida dos veces  ');
    await user.click(screen.getByRole('button', { name: 'Anular venta' }));
    await expect(reason!).resolves.toBe('vendida dos veces');
  });
});
