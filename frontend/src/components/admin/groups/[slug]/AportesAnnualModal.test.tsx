// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps, ReactNode } from 'react';
import AportesAnnualModal from './AportesAnnualModal';

vi.mock('./annual/ConceptModalShell', () => ({ default: ({ children, actions }: { children: ReactNode; actions: ReactNode }) => <>{actions}{children}</> }));
vi.mock('./annual/AnnualMatrix', () => ({ default: () => null }));
vi.mock('./EditDueDateModal', () => ({ default: () => null }));
vi.mock('@/components/admin/DeleteFeesModal', () => ({ default: () => null }));

const props = (over: Partial<ComponentProps<typeof AportesAnnualModal>> = {}): ComponentProps<typeof AportesAnnualModal> => ({
  isOpen: true, onClose: vi.fn(), members: [], fees: [],
  groupConfig: { fees: { enabled: true } }, groupName: 'Nuevo grupo',
  currentTime: new Date('2027-01-01'), cycleYear: 2027, getAvatarColor: () => '',
  onSelectMember: vi.fn(), handleDeleteMonthlyCharges: vi.fn(),
  setShowUnifiedConfig: vi.fn(), newDueDate: '', setNewDueDate: vi.fn(),
  selectedDueDateTypes: [], setSelectedDueDateTypes: vi.fn(), updatingDueDate: false,
  handleUpdateDueDate: vi.fn(), showEditDueDateModal: false, setShowEditDueDateModal: vi.fn(),
  ...over,
});

describe('Aportes: crear valores', () => {
  it('abre «Crear valores del año», el panel único de cuota, gestión y agasajo', async () => {
    const onCreateValues = vi.fn();
    render(<AportesAnnualModal {...props({ onCreateValues })} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Crear valores del año' }));
    expect(onCreateValues).toHaveBeenCalledOnce();
  });

  it('sin panel disponible no muestra el botón', () => {
    render(<AportesAnnualModal {...props()} />);
    expect(screen.queryByRole('button', { name: 'Crear valores del año' })).toBeNull();
  });
});
