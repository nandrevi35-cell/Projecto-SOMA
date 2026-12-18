// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OverviewTab from './OverviewTab';
import type { GroupDetails, Member } from '@/app/admin/groups/[slug]/types';

vi.mock('./AssignFamilyHeadModal', () => ({ default: () => null }));
vi.mock('./MemberEditModal', () => ({ default: () => null }));
vi.mock('./NotificationsPanel', () => ({ RecipientsModal: () => null }));
vi.mock('@/components/ui/SomaDialog', () => ({ somaConfirm: vi.fn(() => Promise.resolve(true)) }));

describe('group participant status', () => {
  it('shows membership suspension even when the account is active', () => {
    const member = {
      id: 'member-1', first_name: 'Daniel', last_name: 'Caicedo', cedula: '1234567890',
      email: 'daniel@example.com', created_at: '2026-01-01', status: 'suspended', is_active: true,
    } as Member;
    const group = {
      id: 'group-1', slug: 'group-1', name: 'Grupo', created_at: '2026-01-01',
      member_count: 1, members: [member], cycle_year: 2026,
    } as GroupDetails;

    render(<OverviewTab group={group} setShowAddModal={vi.fn()} setMemberToRemove={vi.fn()}
      getAvatarColor={() => 'bg-blue-500'} calculateAge={() => null}
      onAssignFamilyHead={vi.fn()} onUpdateMember={vi.fn()}
      onManageMemberStatus={vi.fn()} onOpenMemberReport={vi.fn()} onSetNotificationMode={vi.fn()} onSetGroupAdmin={vi.fn()}
      notificationsEnabled />);

    // Chip de la vista de celular + insignia del encabezado de escritorio (jsdom no aplica CSS).
    expect(screen.getAllByText('1 suspendido')).toHaveLength(2);
    expect(screen.getAllByText('Suspendido')).toHaveLength(2);
    expect(screen.queryByText('Activo')).not.toBeInTheDocument();
  });

  it('can narrow the member list to suspended people', async () => {
    const user = userEvent.setup();
    const suspended = { id: 'suspended', first_name: 'Daniel', last_name: 'Caicedo', cedula: '1', email: 'a@example.com', created_at: '2026-01-01', status: 'suspended', is_active: true } as Member;
    const active = { id: 'active', first_name: 'Ana', last_name: 'Vera', cedula: '2', email: 'b@example.com', created_at: '2026-01-01', status: 'active', is_active: true } as Member;
    const group = { id: 'group-1', slug: 'group-1', name: 'Grupo', created_at: '2026-01-01', member_count: 2, members: [suspended, active], cycle_year: 2026 } as GroupDetails;

    render(<OverviewTab group={group} setShowAddModal={vi.fn()} setMemberToRemove={vi.fn()}
      getAvatarColor={() => 'bg-blue-500'} calculateAge={() => null}
      onAssignFamilyHead={vi.fn()} onUpdateMember={vi.fn()}
      onManageMemberStatus={vi.fn()} onOpenMemberReport={vi.fn()} onSetNotificationMode={vi.fn()} onSetGroupAdmin={vi.fn()}
      notificationsEnabled />);

    expect(screen.getAllByText('Vera - Ana')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Ver suspendidos' }));
    expect(screen.queryByText('Vera - Ana')).not.toBeInTheDocument();
    expect(screen.getAllByText('Caicedo - Daniel')).toHaveLength(2);
  });

  it('opens the member report when the name is selected', async () => {
    const onOpenMemberReport = vi.fn();
    const member = { id: 'member-1', first_name: 'Daniel', last_name: 'Caicedo', cedula: '1', email: 'a@example.com', created_at: '2026-01-01', status: 'active', is_active: true } as Member;
    const group = { id: 'group-1', slug: 'group-1', name: 'Grupo', created_at: '2026-01-01', member_count: 1, members: [member], cycle_year: 2026 } as GroupDetails;
    render(<OverviewTab group={group} setShowAddModal={vi.fn()} setMemberToRemove={vi.fn()}
      getAvatarColor={() => 'bg-blue-500'} calculateAge={() => null}
      onAssignFamilyHead={vi.fn()} onUpdateMember={vi.fn()}
      onManageMemberStatus={vi.fn()} onOpenMemberReport={onOpenMemberReport} onSetNotificationMode={vi.fn()} onSetGroupAdmin={vi.fn()}
      notificationsEnabled />);
    await userEvent.click(screen.getAllByRole('button', { name: 'Caicedo - Daniel' })[0]);
    expect(onOpenMemberReport).toHaveBeenCalledWith('member-1');
  });

  it('shows the group admin badge and lets the SOMA admin toggle it from the row', async () => {
    const onSetGroupAdmin = vi.fn(() => Promise.resolve({ success: true }));
    const admin = { id: 'm-admin', user_id: 'u-admin', first_name: 'Ana', last_name: 'Vera', cedula: '2', email: 'b@example.com', created_at: '2026-01-01', status: 'active', is_active: true, is_group_admin: true } as Member;
    const plain = { id: 'm-plain', user_id: 'u-plain', first_name: 'Daniel', last_name: 'Caicedo', cedula: '1', email: 'a@example.com', created_at: '2026-01-01', status: 'active', is_active: true } as Member;
    const group = { id: 'group-1', slug: 'group-1', name: 'Grupo', created_at: '2026-01-01', member_count: 2, members: [admin, plain], cycle_year: 2026 } as GroupDetails;
    render(<OverviewTab group={group} setShowAddModal={vi.fn()} setMemberToRemove={vi.fn()}
      getAvatarColor={() => 'bg-blue-500'} calculateAge={() => null}
      onAssignFamilyHead={vi.fn()} onUpdateMember={vi.fn()}
      onManageMemberStatus={vi.fn()} onOpenMemberReport={vi.fn()} onSetNotificationMode={vi.fn()} onSetGroupAdmin={onSetGroupAdmin}
      notificationsEnabled={false} />);

    // Celular + escritorio (jsdom no aplica CSS): solo Ana lleva la marca.
    expect(screen.getAllByText('Admin')).toHaveLength(2);
    // Se marca aunque el grupo no use avisos (antes solo existía dentro de «Avisos»).
    await userEvent.click(screen.getByRole('button', { name: 'Hacer a Caicedo - Daniel administrador del grupo' }));
    expect(onSetGroupAdmin).toHaveBeenCalledWith('u-plain', true);
    await userEvent.click(screen.getByRole('button', { name: 'Quitar a Vera - Ana de administrador del grupo' }));
    expect(onSetGroupAdmin).toHaveBeenCalledWith('u-admin', false);
  });
});
