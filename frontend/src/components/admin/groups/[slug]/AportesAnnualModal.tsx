import React, { useState } from 'react';
import { Wallet, Plus, Trash2, CalendarClock, Settings } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import ConceptModalShell from './annual/ConceptModalShell';
import AnnualMatrix from './annual/AnnualMatrix';
import GenerateFeesModal from '@/components/admin/GenerateFeesModal';
import DeleteFeesModal from '@/components/admin/DeleteFeesModal';
import EditDueDateModal from './EditDueDateModal';

interface AportesAnnualModalProps {
    cycleYear?: number;
    isOpen: boolean;
    onClose: () => void;
    members: any[];
    rosterMembers: any[];
    fees: Fee[];
    groupConfig: any;
    groupName: string;
    currentTime: Date;
    getAvatarColor: (first: string, last: string) => string;
    onSelectMember: (memberId: string) => void;
    // Acciones (handlers del hook)
    handleGenerateFees: (data: any) => void;
    handleDeleteMonthlyCharges: (months: string[], types: string[]) => Promise<void>;
    setShowUnifiedConfig: (show: boolean) => void;
    // Estado de "editar vencimiento" (del hook)
    newDueDate: string;
    setNewDueDate: (d: string) => void;
    selectedDueDateTypes: string[];
    setSelectedDueDateTypes: (t: string[]) => void;
    updatingDueDate: boolean;
    handleUpdateDueDate: () => void;
    showEditDueDateModal: boolean;
    setShowEditDueDateModal: (s: boolean) => void;
}

// Incluye 'fine' para que las multas congeladas como cargo aparte (ej. cuota omitida
// saldada vía Suspensión) no queden invisibles -- se muestran como multa, no como base.
const APORTES_TYPES = ['fee', 'Cuota', 'agasajo', 'Agasajo', 'fine'];

export default function AportesAnnualModal(props: AportesAnnualModalProps) {
    const {
        isOpen, onClose, members, rosterMembers, fees, groupConfig, groupName, currentTime, cycleYear,
        getAvatarColor, onSelectMember, handleGenerateFees, handleDeleteMonthlyCharges, setShowUnifiedConfig,
        newDueDate, setNewDueDate, selectedDueDateTypes, setSelectedDueDateTypes, updatingDueDate,
        handleUpdateDueDate, showEditDueDateModal, setShowEditDueDateModal,
    } = props;

    const [showGenerate, setShowGenerate] = useState(false);
    const [showDelete, setShowDelete] = useState(false);

    const feesEnabled = groupConfig?.fees?.enabled;

    const actions = (
        <>
            {feesEnabled && (
                <button
                    onClick={() => setShowGenerate(true)}
                    className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-4 py-2 rounded-xl font-bold text-sm shadow-sm transition-all active:scale-95"
                >
                    <Plus className="w-4 h-4" /> Generar cuotas
                </button>
            )}
            <button
                onClick={() => setShowEditDueDateModal(true)}
                className="flex items-center gap-2 bg-white text-slate-700 border border-slate-200 px-4 py-2 rounded-xl font-bold text-sm hover:bg-slate-50 transition-all active:scale-95"
            >
                <CalendarClock className="w-4 h-4 text-slate-400" /> Vencimiento
            </button>
            <button
                onClick={() => setShowDelete(true)}
                className="flex items-center gap-2 bg-white text-rose-600 border border-rose-200 px-4 py-2 rounded-xl font-bold text-sm hover:bg-rose-50 transition-all active:scale-95"
            >
                <Trash2 className="w-4 h-4" /> Eliminar mes
            </button>
            <button
                onClick={() => setShowUnifiedConfig(true)}
                className="flex items-center gap-2 bg-white text-slate-700 border border-slate-200 px-4 py-2 rounded-xl font-bold text-sm hover:bg-slate-50 transition-all active:scale-95"
            >
                <Settings className="w-4 h-4 text-slate-400" /> Configurar
            </button>
        </>
    );

    return (
        <>
            <ConceptModalShell
                isOpen={isOpen}
                onClose={onClose}
                title="Aportes — Vista Anual"
                subtitle="Cuotas y agasajo por miembro a lo largo del año"
                icon={<Wallet className="w-6 h-6" />}
                actions={actions}
            >
                <AnnualMatrix
                    cycleYear={cycleYear}
                    members={members}
                    fees={fees}
                    chargeTypes={APORTES_TYPES}
                    conceptLabel="Aportes"
                    groupConfig={groupConfig}
                    currentTime={currentTime}
                    getAvatarColor={getAvatarColor}
                    onSelectMember={onSelectMember}
                />
            </ConceptModalShell>

            {showGenerate && (
                <GenerateFeesModal
                    cycleYear={cycleYear}
                    key="generate-fees-aportes-modal"
                    isOpen={showGenerate}
                    onClose={() => setShowGenerate(false)}
                    onGenerate={(selectedMembers, selectedMonths) => {
                        handleGenerateFees({ memberIds: selectedMembers, months: selectedMonths });
                        setShowGenerate(false);
                    }}
                    members={rosterMembers}
                    frequency="monthly"
                    existingCharges={fees}
                    currentDate={currentTime}
                />
            )}

            {showDelete && (
                <DeleteFeesModal
                    isOpen={showDelete}
                    onClose={() => setShowDelete(false)}
                    onDelete={handleDeleteMonthlyCharges}
                    groupName={groupName}
                    availableMonths={Array.from(new Set(fees.filter(f => ['fee', 'agasajo', 'adminFee', 'admin_fee'].includes(f.type)).map(f => f.period))).sort().reverse()}
                />
            )}

            <EditDueDateModal
                isOpen={showEditDueDateModal}
                onClose={() => setShowEditDueDateModal(false)}
                newDueDate={newDueDate}
                setNewDueDate={setNewDueDate}
                selectedDueDateTypes={selectedDueDateTypes}
                setSelectedDueDateTypes={setSelectedDueDateTypes}
                updatingDueDate={updatingDueDate}
                onSave={handleUpdateDueDate}
            />
        </>
    );
}
