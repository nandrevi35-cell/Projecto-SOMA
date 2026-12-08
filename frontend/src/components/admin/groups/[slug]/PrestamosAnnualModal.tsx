import React, { useState } from 'react';
import { Landmark, Plus, History as HistoryIcon, LayoutList, TableProperties, Inbox, Sprout } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import ConceptModalShell from './annual/ConceptModalShell';
import AnnualMatrix from './annual/AnnualMatrix';
import LoanRequestModal from './LoanRequestModal';
import LoanHistoryModal from './LoanHistoryModal';
import { LoanRestructureModal } from './LoanRestructureModal';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import LoanSummaryView from './LoanSummaryView';
import LoanRequestsInbox from './loan-requests/LoanRequestsInbox';
import LoanGoalView from './loan-suggestions/LoanGoalView';
import type { AdminLoanRequest } from '@/lib/loanRequests';

interface PrestamosAnnualModalProps {
    cycleYear?: number;
    groupId?: string;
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
    // Solicitudes de los socios (docs/solicitudes-de-prestamo.md)
    loanRequests: AdminLoanRequest[];
    handleApproveLoanRequest: (request: AdminLoanRequest, form: { amount: number; termMonths: number; note: string }) => Promise<boolean>;
    handleRejectLoanRequest: (request: AdminLoanRequest, reason: string) => Promise<boolean>;
    initialView?: 'summary' | 'calendar' | 'requests';
    /** Grupo con bolsas de capital: muestra «Camino al 65 %» (docs/sugerencias-de-prestamo.md). */
    capitalBooks?: boolean;
}

const LOAN_TYPES = ['loan_capital', 'loan_interest', 'loan_payment'];

export default function PrestamosAnnualModal({
    isOpen, onClose, members, fees, loans, liquidity, groupConfig, currentTime, cycleYear, groupId,
    getAvatarColor, onSelectMember, handleLoanRequest, handleRestructureSuccess,
    loanToDelete, setLoanToDelete, handleDeleteLoan,
    loanRequests, handleApproveLoanRequest, handleRejectLoanRequest, initialView, capitalBooks,
}: PrestamosAnnualModalProps) {
    const [showRequest, setShowRequest] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [restructuringLoan, setRestructuringLoan] = useState<any>(null);
    const [view, setView] = useState<'summary' | 'calendar' | 'requests' | 'goal'>('summary');
    const pendingRequests = loanRequests.filter((r) => r.status === 'pending').length;

    // Al abrirse, arranca en la vista que pidió Caja (Solicitudes si hay pendientes). Se ajusta
    // durante el render, sin efecto, como recomienda React para estado derivado de props.
    const [wasOpen, setWasOpen] = useState(isOpen);
    if (isOpen !== wasOpen) {
        setWasOpen(isOpen);
        if (isOpen) setView(initialView ?? 'summary');
    }

    const actions = (
        <>
            <div className="flex items-center rounded-xl bg-slate-100 p-1">
                <button onClick={() => setView('summary')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${view === 'summary' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <LayoutList className="w-3.5 h-3.5" /> Resumen
                </button>
                <button onClick={() => setView('calendar')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${view === 'calendar' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <TableProperties className="w-3.5 h-3.5" /> Calendario
                </button>
                <button onClick={() => setView('requests')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${view === 'requests' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <Inbox className="w-3.5 h-3.5" /> Solicitudes
                    {pendingRequests > 0 && <span className="ml-0.5 rounded-full bg-amber-500 px-1.5 text-[10px] font-black text-white">{pendingRequests}</span>}
                </button>
                {capitalBooks && (
                    <button onClick={() => setView('goal')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${view === 'goal' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                        <Sprout className="w-3.5 h-3.5" /> Camino al 65 %
                    </button>
                )}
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
                subtitle={view === 'summary' ? 'Estado operativo de capital, cobros y préstamos activos.' : view === 'calendar' ? 'Cuotas de préstamo por miembro a lo largo del año.' : view === 'goal' ? 'Quién no llegaría al interés mínimo del cierre y qué préstamo se le sugiere.' : 'Préstamos que pidieron los socios desde su panel.'}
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
                ) : view === 'goal' ? (
                    <LoanGoalView groupId={groupId} />
                ) : view === 'requests' ? (
                    <LoanRequestsInbox
                        groupId={groupId}
                        requests={loanRequests}
                        groupConfig={groupConfig}
                        liquidity={liquidity}
                        currentTime={currentTime}
                        cycleYear={cycleYear}
                        getAvatarColor={getAvatarColor}
                        onApprove={handleApproveLoanRequest}
                        onReject={handleRejectLoanRequest}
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
                groupId={groupId}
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
