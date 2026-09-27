// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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

  it('excludes suspended members from ordinary manual notice selection', () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
    render(<NotificationsPanel allMembers={[head, suspended]}
      onSetNotificationMode={vi.fn()} onSetGroupAdmin={vi.fn()}
      groupId="group-1" getAvatarColor={() => 'bg-blue-100'} />);

    expect(screen.getByText('vera - ana')).toBeInTheDocument();
    expect(screen.queryByText('villa - kevin')).not.toBeInTheDocument();
    expect(screen.getByText(/socios suspendidos no aparecen/i)).toBeInTheDocument();
  });
});
