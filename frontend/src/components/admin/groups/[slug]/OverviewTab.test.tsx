// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import OverviewTab from './OverviewTab';
import type { GroupDetails, Member } from '@/app/admin/groups/[slug]/types';

vi.mock('./AssignFamilyHeadModal', () => ({ default: () => null }));
vi.mock('./MemberEditModal', () => ({ default: () => null }));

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
      onAssignFamilyHead={vi.fn()} onUpdateMember={vi.fn()} />);

    expect(screen.getByText('1 suspendido')).toBeInTheDocument();
    expect(screen.getAllByText('Suspendido')).toHaveLength(2);
    expect(screen.queryByText('Activo')).not.toBeInTheDocument();
  });
});
