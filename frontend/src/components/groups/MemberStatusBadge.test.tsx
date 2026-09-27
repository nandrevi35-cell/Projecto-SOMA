// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import MemberStatusBadge from './MemberStatusBadge';

describe('MemberStatusBadge', () => {
  it('shows suspension even when the user account is active', () => {
    render(<MemberStatusBadge status="suspended" isActive />);
    expect(screen.getByText('Suspendido')).toHaveClass('text-rose-700');
    expect(screen.queryByText('Activo')).not.toBeInTheDocument();
  });

  it('distinguishes a pending account from an active membership', () => {
    render(<MemberStatusBadge status="active" isActive={false} />);
    expect(screen.getByText('Cuenta pendiente')).toHaveClass('text-amber-800');
  });

  it('shows active only for an active membership and a nonpending account', () => {
    render(<MemberStatusBadge status="active" isActive />);
    expect(screen.getByText('Activo')).toHaveClass('text-emerald-800');
  });

  it('does not claim active when membership state is unavailable', () => {
    render(<MemberStatusBadge isActive />);
    expect(screen.getByText('Estado por verificar')).toBeInTheDocument();
  });
});
