import React from 'react';
import GeneralSummaryTab from './GeneralSummaryTab';
import InterestDistributionTab from './InterestDistributionTab';
import AnnualCloseoutTab from './AnnualCloseoutTab';

interface ReportsTabProps {
    groupId: string;
    loansEnabled: boolean;
}

// "Reportes" fusiona las dos pestañas de solo-lectura que antes vivían separadas en el
// sidebar (Resumen General + Distribución de Intereses). Ambos componentes se
// auto-consultan por groupId, así que aquí solo se componen en secciones. La
// distribución de intereses solo aplica si el módulo de préstamos está activo.
export default function ReportsTab({ groupId, loansEnabled }: ReportsTabProps) {
    return (
        <div className="space-y-10">
            <GeneralSummaryTab groupId={groupId} />
            {loansEnabled && (
                <>
                    <div className="max-w-7xl mx-auto border-t border-slate-200/80" />
                    <InterestDistributionTab groupId={groupId} />
                </>
            )}
            <div className="max-w-7xl mx-auto border-t border-slate-200/80" />
            <AnnualCloseoutTab groupId={groupId} />
        </div>
    );
}
