"use client";

import { useMemberFinance } from '../useMemberFinance';
import { useLoanRequests } from '../useLoanRequests';
import { useLoanSuggestion } from '../useLoanSuggestion';
import LoanSuggestionCard from '@/components/user/panel/LoanSuggestionCard';
import LoanDetail from '@/components/user/panel/LoanDetail';
import LoanRequestsCard from '@/components/user/resumen/LoanRequestsCard';
import { Card, PageTitle, PanelError, PanelLoading } from '@/components/user/panel/ui';

// Préstamo del socio: avance y cuotas de cada préstamo, y pedir uno nuevo (o por qué hoy no
// se puede: la elegibilidad la decide el backend y trae su motivo).
export default function MemberLoanPage() {
    const { slug, loading, error, group, groupConfig, currentTime, today, loans, loanViews } = useMemberFinance();
    const loansEnabled = Boolean(groupConfig?.loans?.enabled);
    const loanRequests = useLoanRequests(loansEnabled ? slug : undefined);
    // Camino al 65 % (docs/sugerencias-de-prestamo.md), solo en grupos con bolsas de capital.
    const suggestion = useLoanSuggestion(loansEnabled && group?.capital_books ? slug : undefined);

    if (loading) return <PanelLoading label="Cargando tu préstamo…" />;
    if (error) return <PanelError message={error} />;

    const sorted = [...loanViews].sort((a, b) => {
        const open = (v: typeof a) => (v.installments.some((i) => i.status !== 'paid') ? 0 : 1);
        return open(a) - open(b);
    });

    return (
        <div className="screen-enter mx-auto max-w-3xl space-y-3 p-4 md:space-y-4 md:p-8">
            <div className="hidden md:block"><PageTitle title="Préstamo" subtitle="Cuánto devolviste, qué cuotas faltan y cómo pedir uno." /></div>

            {!loansEnabled && sorted.length === 0 && (
                <Card><p className="text-sm text-[#4B5A50]">Este grupo no ofrece préstamos.</p></Card>
            )}

            {sorted.map((loan) => (
                <LoanDetail key={loan.id} loan={loan} today={today} createdAt={loans.find((l) => l.id === loan.id)?.created_at} />
            ))}

            {loansEnabled && sorted.length === 0 && (
                <Card><p className="text-sm text-[#4B5A50]">No tienes préstamos en este grupo.</p></Card>
            )}

            {loansEnabled && suggestion.data && (
                <LoanSuggestionCard
                    view={suggestion.data}
                    eligibility={loanRequests.data?.eligibility ?? null}
                    currentTime={currentTime}
                    onCreate={loanRequests.create}
                    onCreated={() => void suggestion.refresh()}
                />
            )}

            {loansEnabled && !loanRequests.data && loanRequests.error && (
                <Card><p className="text-sm text-[#C2412D]">{loanRequests.error}</p></Card>
            )}

            {loansEnabled && loanRequests.data && (
                <LoanRequestsCard
                    data={loanRequests.data}
                    currentTime={currentTime}
                    onCreate={loanRequests.create}
                    onCancel={loanRequests.cancel}
                />
            )}
        </div>
    );
}
