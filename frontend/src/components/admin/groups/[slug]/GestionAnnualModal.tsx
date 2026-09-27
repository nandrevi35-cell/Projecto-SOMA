import React from 'react';
import { Briefcase, Settings } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import ConceptModalShell from './annual/ConceptModalShell';
import AnnualMatrix from './annual/AnnualMatrix';

interface GestionAnnualModalProps {
    cycleYear?: number;
    isOpen: boolean;
    onClose: () => void;
    members: any[];
    fees: Fee[];
    groupConfig: any;
    currentTime: Date;
    getAvatarColor: (first: string, last: string) => string;
    onSelectMember: (memberId: string) => void;
    setShowUnifiedConfig: (show: boolean) => void;
}

const GESTION_TYPES = ['adminFee', 'admin_fee', 'Gestión'];

// Gestión (adminFee) se genera junto con las cuotas -> aquí solo lectura anual + config.
export default function GestionAnnualModal({
    isOpen, onClose, members, fees, groupConfig, currentTime, cycleYear, getAvatarColor, onSelectMember, setShowUnifiedConfig,
}: GestionAnnualModalProps) {
    const actions = (
        <button
            onClick={() => setShowUnifiedConfig(true)}
            className="flex items-center gap-2 bg-white text-slate-700 border border-slate-200 px-4 py-2 rounded-xl font-bold text-sm hover:bg-slate-50 transition-all active:scale-95"
        >
            <Settings className="w-4 h-4 text-slate-400" /> Configurar
        </button>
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
        </ConceptModalShell>
    );
}
