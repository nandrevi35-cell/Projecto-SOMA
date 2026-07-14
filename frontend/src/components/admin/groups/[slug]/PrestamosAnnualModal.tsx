import React, { useState } from 'react';
import { Landmark, Plus, History as HistoryIcon } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import ConceptModalShell from './annual/ConceptModalShell';
import AnnualMatrix from './annual/AnnualMatrix';
import LoanRequestModal from './LoanRequestModal';
import LoanHistoryModal from './LoanHistoryModal';
import { LoanRestructureModal } from './LoanRestructureModal';
import ConfirmationModal from '@/components/ui/ConfirmationModal';

interface PrestamosAnnualModalProps {
    isOpen: boolean;
    onClose: () => void;
    members: any[];
    fees: Fee[];
    loans: any[];
    liquidity: { totalPaid: number; totalApproved: number; availableLiquidity: number };
    groupConfig: any;
    currentTime: Date;
    getAvatarColor: (first: string, last: string) => string;
    onSelectMember: (memberId: string) => void;
    // Handlers del hook
    handleLoanRequest: (data: any) => Promise<void>;
    handleRestructureSuccess: () => void;
    loanToDelete: any;
    setLoanToDelete: (loan: any) => void;
    handleDeleteLoan: () => Promise<void>;
}

const LOAN_TYPES = ['loan_capital', 'loan_interest', 'loan_payment'];

export default function PrestamosAnnualModal({
    isOpen, onClose, members, fees, loans, liquidity, groupConfig, currentTime,
    getAvatarColor, onSelectMember, handleLoanRequest, handleRestructureSuccess,
    loanToDelete, setLoanToDelete, handleDeleteLoan,
}: PrestamosAnnualModalProps) {
    const [showRequest, setShowRequest] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [restructuringLoan, setRestructuringLoan] = useState<any>(null);

    const actions = (
        <>
            <button
                onClick={() => setShowHistory(true)}
                className="flex items-center gap-2 bg-white text-slate-700 border border-slate-200 px-4 py-2 rounded-xl font-bold text-sm hover:bg-slate-50 transition-all active:scale-95"
            >
                <HistoryIcon className="w-4 h-4 text-slate-400" /> Historial
            </button>
            <button
                onClick={() => setShowRequest(true)}
                className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-4 py-2 rounded-xl font-bold text-sm shadow-sm transition-all active:scale-95"
            >
                <Plus className="w-4 h-4" /> Generar préstamo
            </button>
        </>
    );

    return (
        <>
            <ConceptModalShell
                isOpen={isOpen}
                onClose={onClose}
                title="Préstamos — Vista Anual"
                subtitle="Cuotas de préstamo (capital + interés) por miembro a lo largo del año"
                icon={<Landmark className="w-6 h-6" />}
                actions={actions}
            >
                <AnnualMatrix
                    members={members}
                    fees={fees}
                    chargeTypes={LOAN_TYPES}
                    conceptLabel="Préstamos"
                    groupConfig={groupConfig}
                    currentTime={currentTime}
                    loans={loans}
                    getAvatarColor={getAvatarColor}
                    onSelectMember={onSelectMember}
                    loanColoring
                />
            </ConceptModalShell>

            <LoanRequestModal
                isOpen={showRequest}
                onClose={() => setShowRequest(false)}
                members={members}
                groupConfig={groupConfig}
                currentTime={currentTime}
                liquidity={liquidity}
                onSubmit={handleLoanRequest}
            />

            <LoanHistoryModal
                isOpen={showHistory}
                onClose={() => setShowHistory(false)}
                loans={loans}
                fees={fees}
                members={members}
                getAvatarColor={getAvatarColor}
                onRestructure={(loan) => setRestructuringLoan(loan)}
                onDelete={(target) => setLoanToDelete(target)}
            />

            {restructuringLoan && (
                <LoanRestructureModal
                    isOpen={!!restructuringLoan}
                    onClose={() => setRestructuringLoan(null)}
                    loan={restructuringLoan}
                    paidCharges={fees.filter((f: any) =>
                        (f.type === 'loan_payment' || f.type === 'loan_capital') &&
                        f.status === 'paid' &&
                        (f.loan_id === restructuringLoan.id || f.notes?.includes(restructuringLoan.id))
                    )}
                    onSuccess={() => {
                        handleRestructureSuccess();
                        setRestructuringLoan(null);
                    }}
                />
            )}

            <ConfirmationModal
                isOpen={!!loanToDelete}
                onClose={() => setLoanToDelete(null)}
                onConfirm={handleDeleteLoan}
                title="¿Eliminar Préstamo?"
                message={`¿Estás seguro de que deseas eliminar el préstamo de ${loanToDelete?.memberName || 'este socio'} por $${Number(loanToDelete?.amount || '0').toFixed(2)}? Esta acción no se puede deshacer.`}
                type="danger"
                confirmText="Eliminar"
            />
        </>
    );
}
