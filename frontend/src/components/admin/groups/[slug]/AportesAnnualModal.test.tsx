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
vi.mock('@/components/admin/GenerateFeesModal', () => ({ default: ({ onGenerate }: { onGenerate: (members: string[], months: string[]) => void }) => <button onClick={() => onGenerate(['member'], ['2027-02'])}>Generar selección</button> }));

describe('annual contributions generation', () => {
  it('submits the selected months under the API contract', async () => {
    const handleGenerateFees = vi.fn();
    const props: ComponentProps<typeof AportesAnnualModal> = {
      isOpen: true, onClose: vi.fn(), members: [], rosterMembers: [], fees: [],
      groupConfig: { fees: { enabled: true } }, groupName: 'Nuevo grupo',
      currentTime: new Date('2027-01-01'), cycleYear: 2027, getAvatarColor: () => '',
      onSelectMember: vi.fn(), handleGenerateFees, handleDeleteMonthlyCharges: vi.fn(),
      setShowUnifiedConfig: vi.fn(), newDueDate: '', setNewDueDate: vi.fn(),
      selectedDueDateTypes: [], setSelectedDueDateTypes: vi.fn(), updatingDueDate: false,
      handleUpdateDueDate: vi.fn(), showEditDueDateModal: false, setShowEditDueDateModal: vi.fn(),
    };
    const user = userEvent.setup();
    render(<AportesAnnualModal {...props} />);
    await user.click(screen.getByRole('button', { name: 'Generar cuotas' }));
    await user.click(screen.getByRole('button', { name: 'Generar selección' }));
    expect(handleGenerateFees).toHaveBeenCalledWith({ memberIds: ['member'], months: ['2027-02'] });
  });
});
