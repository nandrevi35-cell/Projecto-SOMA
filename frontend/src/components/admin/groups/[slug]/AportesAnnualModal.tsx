import React, { useState } from 'react';
import { Wallet, CalendarPlus, Trash2, CalendarClock, Settings } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import ConceptModalShell from './annual/ConceptModalShell';
import AnnualMatrix from './annual/AnnualMatrix';
import DeleteFeesModal from '@/components/admin/DeleteFeesModal';
import EditDueDateModal from './EditDueDateModal';
import { useAdminAccess } from '@/context/AdminAccessContext';

interface AportesAnnualModalProps {
    cycleYear?: number;
    isOpen: boolean;
    onClose: () => void;
    members: any[];
    fees: Fee[];
    groupConfig: any;
    groupName: string;
    currentTime: Date;
    getAvatarColor: (first: string, last: string) => string;
    onSelectMember: (memberId: string) => void;
    // Acciones (handlers del hook)
    // Abre «Crear valores del año» (cuota, gestión y agasajo en un solo panel, en Caja).
    onCreateValues?: () => void;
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
// El agasajo se paga de enero a su vencimiento: va como franja, no en la celda de enero.
const AGASAJO_TYPES = ['agasajo', 'Agasajo'];

export default function AportesAnnualModal(props: AportesAnnualModalProps) {
    const {
        isOpen, onClose, members, fees, groupConfig, groupName, currentTime, cycleYear,
        getAvatarColor, onSelectMember, onCreateValues, handleDeleteMonthlyCharges, setShowUnifiedConfig,
        newDueDate, setNewDueDate, selectedDueDateTypes, setSelectedDueDateTypes, updatingDueDate,
        handleUpdateDueDate, showEditDueDateModal, setShowEditDueDateModal,
    } = props;

    const [showDelete, setShowDelete] = useState(false);

    const { manageYearValues } = useAdminAccess();
    const actions = (
        <>
            {onCreateValues && (
                <button
                    onClick={onCreateValues}
                    className="flex items-center gap-2 bg-[#1E4D2B] hover:bg-[#173C21] text-[#F6F5F0] px-4 py-2 rounded-xl font-bold text-sm shadow-sm transition-all active:scale-95"
                >
                    <CalendarPlus className="w-4 h-4 text-[#C9A24A]" /> Crear valores del año
                </button>
            )}
            {manageYearValues && <><button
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
            </button></>}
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
                    spanTypes={AGASAJO_TYPES}
                    groupConfig={groupConfig}
                    currentTime={currentTime}
                    getAvatarColor={getAvatarColor}
                    onSelectMember={onSelectMember}
                />
            </ConceptModalShell>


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
