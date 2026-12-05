// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NotificationsPanel, { RecipientsModal } from './NotificationsPanel';
import type { Member } from '@/app/admin/groups/[slug]/types';

const head = { id: 'head', first_name: 'Ana', last_name: 'Vera', status: 'active', is_active: true } as Member;
const dependent = { id: 'dependent', first_name: 'Daniel', last_name: 'Caicedo', family_head_id: 'head', status: 'active', is_active: true } as Member;
const suspended = { id: 'suspended', first_name: 'Kevin', last_name: 'Villa', status: 'suspended', is_active: true } as Member;

afterEach(() => vi.unstubAllGlobals());

describe('group notices', () => {
  it('opens the selected member family when entering preferences from Miembros', () => {
    render(<RecipientsModal allMembers={[head, dependent, suspended]} initialMember={dependent}
      onSetNotificationMode={vi.fn()} onSetGroupAdmin={vi.fn()} onClose={vi.fn()}
      getAvatarColor={() => 'bg-blue-100'} />);

    expect(screen.getByText('vera - ana')).toBeInTheDocument();
    expect(screen.getByText('caicedo - daniel')).toBeInTheDocument();
    expect(screen.queryByText('villa - kevin')).not.toBeInTheDocument();
  });

  it('keeps automatic notice settings without showing the removed manual panel', () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ enabled: true }) }));
    render(<NotificationsPanel groupId="group-1" cycleYear={2026} />);

    expect(screen.getByText('Avisos automáticos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Avisos automáticos.*Configurar automatización/ })).toBeInTheDocument();
    expect(screen.queryByText('Avisos de pago')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /enviar \(/i })).not.toBeInTheDocument();
  });

  it('opens the same suspension detail from notice recipients', async () => {
    const openDetails = vi.fn();
    render(<RecipientsModal allMembers={[head, suspended]}
      onSetNotificationMode={vi.fn()} onSetGroupAdmin={vi.fn()} onClose={vi.fn()}
      onOpenSuspensionDetails={openDetails} getAvatarColor={() => 'bg-blue-100'} />);

    expect(screen.getByText('Suspendido')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver detalle de suspensión' }));
    expect(openDetails).toHaveBeenCalledWith('suspended');
  });
});
