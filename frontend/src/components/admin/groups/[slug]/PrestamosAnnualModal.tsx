import React, { useState } from 'react';
import { Landmark, Plus, History as HistoryIcon, LayoutList, TableProperties } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import ConceptModalShell from './annual/ConceptModalShell';
import AnnualMatrix from './annual/AnnualMatrix';
import LoanRequestModal from './LoanRequestModal';
import LoanHistoryModal from './LoanHistoryModal';
import { LoanRestructureModal } from './LoanRestructureModal';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import LoanSummaryView from './LoanSummaryView';

interface PrestamosAnnualModalProps {
    cycleYear?: number;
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
    handleLoanRequest: (data: any) => Promise<boolean | void>;
    handleRestructureSuccess: () => void;
    loanToDelete: any;
    setLoanToDelete: (loan: any) => void;
    handleDeleteLoan: () => Promise<void>;
}

const LOAN_TYPES = ['loan_capital', 'loan_interest', 'loan_payment'];

export default function PrestamosAnnualModal({
    isOpen, onClose, members, fees, loans, liquidity, groupConfig, currentTime, cycleYear,
    getAvatarColor, onSelectMember, handleLoanRequest, handleRestructureSuccess,
    loanToDelete, setLoanToDelete, handleDeleteLoan,
}: PrestamosAnnualModalProps) {
    const [showRequest, setShowRequest] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [restructuringLoan, setRestructuringLoan] = useState<any>(null);
    const [view, setView] = useState<'summary' | 'calendar'>('summary');

    const actions = (
        <>
            <div className="flex items-center rounded-xl bg-slate-100 p-1">
                <button onClick={() => setView('summary')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${view === 'summary' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <LayoutList className="w-3.5 h-3.5" /> Resumen
                </button>
                <button onClick={() => setView('calendar')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${view === 'calendar' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <TableProperties className="w-3.5 h-3.5" /> Calendario
                </button>
            </div>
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
                title="Préstamos"
                subtitle={view === 'summary' ? 'Estado operativo de capital, cobros y préstamos activos.' : 'Cuotas de préstamo por miembro a lo largo del año.'}
                icon={<Landmark className="w-6 h-6" />}
                actions={actions}
            >
                {view === 'summary' ? (
                    <LoanSummaryView
                        loans={loans}
                        fees={fees}
                        members={members}
                        currentTime={currentTime}
                        onSelectMember={onSelectMember}
                        onRestructure={setRestructuringLoan}
                        onDelete={(target) => setLoanToDelete(target)}
                    />
                ) : (
                    <AnnualMatrix
                        cycleYear={cycleYear}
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
                )}
            </ConceptModalShell>

            <LoanRequestModal
                isOpen={showRequest}
                onClose={() => setShowRequest(false)}
                members={members}
                groupConfig={groupConfig}
                currentTime={currentTime}
                liquidity={liquidity}
                onSubmit={handleLoanRequest}
                cycleYear={cycleYear}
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
