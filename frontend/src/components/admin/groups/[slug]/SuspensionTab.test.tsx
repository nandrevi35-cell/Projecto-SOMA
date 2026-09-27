// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SuspensionTab from './SuspensionTab';
import type { Member } from '@/app/admin/groups/[slug]/types';

afterEach(() => vi.unstubAllGlobals());

describe('member-focused suspension view', () => {
  it('opens the chosen member directly without a second picker', () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
    const member = { id: 'member-1', first_name: 'Daniel', last_name: 'Caicedo', cedula: '123', status: 'suspended', is_active: true } as Member;

    render(<SuspensionTab focusedMemberId="member-1" groupId="group-1" members={[member]}
      fees={[]} loans={[]} groupConfig={{}} currentTime={new Date('2026-09-27T12:00:00Z')}
      getAvatarColor={() => 'bg-blue-100'} handleSetMemberSuspension={vi.fn()}
      handleDeletePendingFees={vi.fn()} handleWaiveLoanInterest={vi.fn()}
      handleConsolidateLoanCapital={vi.fn()} handleSettleMemberSavings={vi.fn()}
      handleUndoMemberAction={vi.fn()} handleSendClosureReport={vi.fn()} />);

    expect(screen.getByText('caicedo - daniel')).toBeInTheDocument();
    expect(screen.getByText('Reactivar socio')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Buscar socio...')).not.toBeInTheDocument();
  });
});
