"use client";

import { useState } from 'react';
import { SavedCopyNotice } from '@/components/user/panel/SavedCopyNotice';
import { useMemberFinance } from '../useMemberFinance';
import { DueList, PaidList, YearClock } from '@/components/user/panel/PaymentLists';
import HowToPay from '@/components/user/panel/HowToPay';
import { PageTitle, PanelError, PanelLoading } from '@/components/user/panel/ui';
import { fmtMoney2 } from '@/lib/memberFinance';
import AccountSwitcher from '@/components/user/panel/AccountSwitcher';

type Tab = 'porPagar' | 'pagados';

// Pagos del socio: lo que debe (atrasado y por fecha), lo que ya pagó (con fecha) y su año
// mes a mes. Reemplaza "Lo que debo", "Próximos vencimientos" y la matriz anual del Resumen.
export default function MemberPaymentsPage() {
    const { slug, loading, error, savedAt, updateFailed, today, due, paidHistory, months, year } = useMemberFinance();
    const [tab, setTab] = useState<Tab>('porPagar');
    const [howToPay, setHowToPay] = useState(false);

    if (loading) return <PanelLoading label="Cargando tus pagos…" />;
    if (error) return <PanelError message={error} />;

    const tabs: { key: Tab; label: string }[] = [{ key: 'porPagar', label: 'Por pagar' }, { key: 'pagados', label: 'Pagados' }];

    return (
        <div className="screen-enter mx-auto max-w-3xl space-y-3 p-4 md:space-y-4 md:p-8">
            <div className="hidden md:block"><PageTitle title="Pagos" subtitle="Lo que debes, lo que ya pagaste y tu año mes a mes." /></div>
            <SavedCopyNotice savedAt={savedAt} failed={updateFailed} />

            <AccountSwitcher slug={slug} />

            <YearClock months={months} year={year} />

            <div className="relative grid grid-cols-2 gap-1 rounded-2xl bg-[#EAE7DD] p-1" role="tablist" aria-label="Pagos">
                {/* Fondo blanco que se desliza a la pestaña elegida (solo transform). */}
                <span
                    aria-hidden="true"
                    className="absolute inset-y-1 left-1 w-[calc(50%-6px)] rounded-xl bg-white shadow-[0_1px_3px_rgba(19,37,26,0.12)] transition-transform duration-[var(--duration-base)] ease-out"
                    style={{ transform: tab === 'pagados' ? 'translateX(calc(100% + 4px))' : 'none' }}
                />
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={tab === t.key}
                        onClick={() => setTab(t.key)}
                        className={`press relative min-h-11 rounded-xl text-sm font-extrabold ${tab === t.key ? 'text-[#13251A]' : 'text-[#4B5A50]'}`}
                    >
                        {t.label}{t.key === 'porPagar' && due.total > 0 ? ` · ${fmtMoney2(due.total)}` : ''}
                    </button>
                ))}
            </div>

            <div key={tab} className="tab-enter space-y-4">
                {tab === 'porPagar' ? (
                    <>
                        <DueList due={due} today={today} />
                        {due.total > 0 && (
                            <button type="button" onClick={() => setHowToPay(true)} className="press min-h-12 w-full rounded-2xl bg-[#EFEDE6] text-sm font-extrabold text-[#13251A]">
                                Cómo pagar
                            </button>
                        )}
                    </>
                ) : (
                    <PaidList history={paidHistory} today={today} />
                )}
            </div>

            {howToPay && <HowToPay onClose={() => setHowToPay(false)} />}
        </div>
    );
}
