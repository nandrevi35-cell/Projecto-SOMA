"use client";

import React from 'react';
import { useUserPaymentLogic } from './useUserPaymentLogic';
import PaymentHeader from '@/components/user/groups/[slug]/pagos/PaymentHeader';
import StatsCards from '@/components/user/groups/[slug]/pagos/StatsCards';
import MonthSelector from '@/components/user/groups/[slug]/pagos/MonthSelector';
import ChargesList from '@/components/user/groups/[slug]/pagos/ChargesList';
import FineExplanationModal from '@/components/user/groups/[slug]/pagos/FineExplanationModal';

export default function UserAportesPage() {
    const {
        slug,
        loading,
        totalAhorrado,
        pendientePago,
        nextDue,
        periods,
        selectedPeriod,
        setSelectedPeriod,
        activeCharges,
        handlePrevPeriod,
        handleNextPeriod,
        scrollContainerRef,
        fineExplanation,
        setFineExplanation,
        getStatus,
        calculateFine,
        groupConfig,
        currentTime
    } = useUserPaymentLogic();

    if (loading) return (
        <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-8">
            <div className="flex flex-col items-center gap-4">
                <div className="w-12 h-12 border-4 border-emerald-500/20 border-t-emerald-600 rounded-full animate-spin" />
                <p className="text-slate-500 font-bold animate-pulse">Cargando tus aportes...</p>
            </div>
        </div>
    );

    return (
        <div className="p-4 md:p-8 max-w-[1200px] mx-auto min-h-screen">
            <PaymentHeader
                slug={slug as string}
                pendientePago={pendientePago}
            />

            <StatsCards
                totalAhorrado={totalAhorrado}
                pendientePago={pendientePago}
                nextDue={nextDue}
                getStatus={getStatus}
            />

            <MonthSelector
                periods={periods}
                selectedPeriod={selectedPeriod}
                onSelect={setSelectedPeriod}
                onPrev={handlePrevPeriod}
                onNext={handleNextPeriod}
                scrollRef={scrollContainerRef}
            />

            <ChargesList
                selectedPeriod={selectedPeriod}
                charges={activeCharges}
                currentTime={currentTime}
                getStatus={getStatus}
                calculateFine={calculateFine}
                onViewFine={(charge, fine, days) => setFineExplanation({
                    chargeType: charge.type === 'fee' ? 'Cuota Mensual' : 'Aporte Agasajo',
                    amount: charge.amount,
                    dueDate: charge.due_date,
                    daysOverdue: days,
                    fineAmount: fine,
                    fineType: groupConfig.fees?.fineType
                })}
                groupConfig={groupConfig}
            />

            <FineExplanationModal
                explanation={fineExplanation}
                onClose={() => setFineExplanation(null)}
                groupConfig={groupConfig}
            />
        </div>
    );
}
