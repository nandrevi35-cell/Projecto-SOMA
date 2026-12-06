"use client";

import { useState } from 'react';
import Link from 'next/link';
import { HandCoins, ChevronRight } from 'lucide-react';
import { useMemberFinance } from './useMemberFinance';
import { useLoanRequests } from './useLoanRequests';
import { useMemberCapital } from './useMemberCapital';
import MemberCapitalCard from '@/components/user/panel/MemberCapitalCard';
import MemberCloseoutCard from '@/components/user/panel/MemberCloseoutCard';
import { useMemberCloseout } from './useMemberCloseout';
import { useMemberFailures } from './useMemberFailures';
import FailedMonthsCard from '@/components/user/panel/FailedMonthsCard';
import { DueCard, SavingsCard, LoanBrief } from '@/components/user/panel/HomeCards';
import HowToPay from '@/components/user/panel/HowToPay';
import { Card, PanelError, PanelLoading } from '@/components/user/panel/ui';
import { monthsLabel } from '@/lib/loanRequests';
import { fmtMoney2 } from '@/lib/memberFinance';

const WEEKDAY = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', weekday: 'long', day: 'numeric', month: 'long' });

// Inicio del socio: responde, en este orden, "¿cuánto debo y para cuándo?",
// "¿cuánto llevo ahorrado?" y "¿cómo va mi préstamo?". El detalle de cada respuesta vive
// en su sección (Pagos, Préstamo); aquí cada número aparece una sola vez.
export default function MemberHomePage() {
    const { slug, loading, error, group, groupConfig, currentTime, today, kpis, savingsStacked, due, loanViews } = useMemberFinance();
    const loanRequests = useLoanRequests(groupConfig?.loans?.enabled ? slug : undefined);
    // Grupos con bolsas de capital y ahorro extra (docs/ahorro-extra.md).
    const capital = useMemberCapital(group?.capital_books ? slug : undefined);
    // Cierre del año (solo con el cierre aprobado): lo que le toca en diciembre.
    const closeout = useMemberCloseout(slug);
    const failures = useMemberFailures(slug);
    const [howToPay, setHowToPay] = useState(false);

    if (loading) return <PanelLoading label="Cargando tu resumen…" />;
    if (error) return <PanelError message={error} />;

    const base = `/groups/${slug}`;
    const activeLoans = loanViews.filter((loan) => loan.installments.some((i) => i.status !== 'paid'));
    const eligibility = loanRequests.data?.eligibility;
    const pendingRequest = loanRequests.data?.requests.find((r) => r.status === 'pending');

    return (
        <div className="screen-enter mx-auto max-w-3xl space-y-3 p-4 md:space-y-4 md:p-8">
            <header className="px-1">
                <p className="text-sm text-slate-500 first-letter:uppercase">{WEEKDAY.format(currentTime)}</p>
                <h1 className="truncate text-xl font-black tracking-tight text-slate-900 md:text-3xl">{group?.name}</h1>
            </header>

            {closeout && <MemberCloseoutCard data={closeout} />}

            <DueCard due={due} today={today} pagosHref={`${base}/pagos`} onHowToPay={() => setHowToPay(true)} />

            {failures && <FailedMonthsCard data={failures} />}

            <SavingsCard total={kpis.ahorroTotal} cuotas={kpis.ahorroCuotas} agasajo={kpis.ahorroAgasajo} series={savingsStacked} />

            {/* Mi capital trabajando: bolsas, historia del dinero y retiros (grupos con bolsas) */}
            {capital.data?.books?.enabled && (
                <MemberCapitalCard data={capital.data} onRequestWithdrawal={capital.requestWithdrawal} onCancelWithdrawal={capital.cancelWithdrawal} />
            )}

            {activeLoans.map((loan) => <LoanBrief key={loan.id} loan={loan} href={`${base}/prestamo`} />)}

            {pendingRequest ? (
                <Link href={`${base}/prestamo`} className="press block rounded-3xl">
                    <Card tone="warn" className="flex items-center gap-3">
                        <HandCoins className="h-6 w-6 shrink-0 text-amber-700" aria-hidden="true" />
                        <p className="flex-1 text-sm text-amber-900"><b>Tu solicitud de préstamo está en revisión.</b> Te avisaremos por WhatsApp.</p>
                        <ChevronRight className="h-5 w-5 text-amber-700" aria-hidden="true" />
                    </Card>
                </Link>
            ) : eligibility?.canRequest && (
                <Link href={`${base}/prestamo`} className="press block rounded-3xl">
                    <Card tone="soft" className="flex items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-emerald-700"><HandCoins className="h-5 w-5" aria-hidden="true" /></span>
                        <div className="min-w-0 flex-1">
                            <p className="font-black text-slate-900">¿Necesitas un préstamo?</p>
                            <p className="text-sm text-slate-600">{eligibility.maxAmount > 0 ? `Hasta ${fmtMoney2(eligibility.maxAmount)} · ` : ''}plazo de hasta {monthsLabel(eligibility.maxTerm)} · {eligibility.interestRate}% al mes</p>
                        </div>
                        <ChevronRight className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                    </Card>
                </Link>
            )}

            {howToPay && <HowToPay onClose={() => setHowToPay(false)} />}
        </div>
    );
}
