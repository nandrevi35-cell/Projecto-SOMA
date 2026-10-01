// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import MobileDisclosure from './MobileDisclosure';
it('reveals secondary actions without executing or resetting them', async () => {
  const action = vi.fn();
  render(<MobileDisclosure title="Gestionar miembro"><button onClick={action}>Editar</button><input aria-label="Nota" defaultValue="Pendiente" /></MobileDisclosure>);
  const trigger = screen.getByRole('button', { name: 'Gestionar miembro' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(action).not.toHaveBeenCalled();
  await userEvent.type(screen.getByRole('textbox', {name:'Nota'}), ' de revisión');
  await userEvent.click(trigger);
  await userEvent.click(trigger);
  expect(screen.getByRole('textbox', {name:'Nota'})).toHaveValue('Pendiente de revisión');
  await userEvent.click(screen.getByRole('button', {name:'Editar'}));
  expect(action).toHaveBeenCalledTimes(1);
});
