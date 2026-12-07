import React from 'react';
import { Briefcase, CalendarPlus, Settings } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import ConceptModalShell from './annual/ConceptModalShell';
import AnnualMatrix from './annual/AnnualMatrix';
import AdminFeePayoutPanel from './admin-fee/AdminFeePayoutPanel';

interface GestionAnnualModalProps {
    cycleYear?: number;
    /** Para el pago de la gestión a la administración (docs/pago-de-gestion.md). */
    groupId?: string;
    isOpen: boolean;
    onClose: () => void;
    members: any[];
    fees: Fee[];
    groupConfig: any;
    currentTime: Date;
    getAvatarColor: (first: string, last: string) => string;
    onSelectMember: (memberId: string) => void;
    setShowUnifiedConfig: (show: boolean) => void;
    // Abre «Crear valores del año» (la gestión se crea junto con la cuota y el agasajo).
    onCreateValues?: () => void;
}

const GESTION_TYPES = ['adminFee', 'admin_fee', 'Gestión'];

// Gestión (adminFee) se crea en «Crear valores del año», junto con cuota y agasajo.
export default function GestionAnnualModal({
    isOpen, onClose, members, fees, groupConfig, currentTime, cycleYear, groupId, getAvatarColor, onSelectMember, setShowUnifiedConfig, onCreateValues,
}: GestionAnnualModalProps) {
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
        <button
            onClick={() => setShowUnifiedConfig(true)}
            className="flex items-center gap-2 bg-white text-slate-700 border border-slate-200 px-4 py-2 rounded-xl font-bold text-sm hover:bg-slate-50 transition-all active:scale-95"
        >
            <Settings className="w-4 h-4 text-slate-400" /> Configurar
        </button>
        </>
    );

    return (
        <ConceptModalShell
            isOpen={isOpen}
            onClose={onClose}
            title="Gestión — Vista Anual"
            subtitle="Gastos de gestión (adminFee) cobrados por miembro a lo largo del año"
            icon={<Briefcase className="w-6 h-6" />}
            actions={actions}
        >
            <AnnualMatrix
                cycleYear={cycleYear}
                members={members}
                fees={fees}
                chargeTypes={GESTION_TYPES}
                conceptLabel="Gestión"
                groupConfig={groupConfig}
                currentTime={currentTime}
                getAvatarColor={getAvatarColor}
                onSelectMember={onSelectMember}
            />
            {groupId && (
                <div className="mt-6 rounded-[26px] bg-[#F6F5F0] p-3 sm:p-5">
                    <AdminFeePayoutPanel groupId={groupId} />
                </div>
            )}
        </ConceptModalShell>
    );
}
