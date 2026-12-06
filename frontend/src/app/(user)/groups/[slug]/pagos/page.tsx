"use client";

import { useState } from 'react';
import { useMemberFinance } from '../useMemberFinance';
import { DueList, PaidList, YearMonths } from '@/components/user/panel/PaymentLists';
import HowToPay from '@/components/user/panel/HowToPay';
import { PageTitle, PanelError, PanelLoading } from '@/components/user/panel/ui';
import { fmtMoney2 } from '@/lib/memberFinance';

type Tab = 'porPagar' | 'pagados';

// Pagos del socio: lo que debe (atrasado y por fecha), lo que ya pagó (con fecha) y su año
// mes a mes. Reemplaza "Lo que debo", "Próximos vencimientos" y la matriz anual del Resumen.
export default function MemberPaymentsPage() {
    const { loading, error, today, due, paidHistory, months, year } = useMemberFinance();
    const [tab, setTab] = useState<Tab>('porPagar');
    const [howToPay, setHowToPay] = useState(false);

    if (loading) return <PanelLoading label="Cargando tus pagos…" />;
    if (error) return <PanelError message={error} />;

    const tabs: { key: Tab; label: string }[] = [{ key: 'porPagar', label: 'Por pagar' }, { key: 'pagados', label: 'Pagados' }];

    return (
        <div className="screen-enter mx-auto max-w-3xl space-y-4 p-4 md:p-8">
            <div className="hidden md:block"><PageTitle title="Pagos" subtitle="Lo que debes, lo que ya pagaste y tu año mes a mes." /></div>

            <div className="relative grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Pagos">
                {/* Fondo blanco que se desliza a la pestaña elegida (solo transform). */}
                <span
                    aria-hidden="true"
                    className="absolute inset-y-1 left-1 w-[calc(50%-6px)] rounded-xl bg-white shadow-sm transition-transform duration-[var(--duration-base)] ease-out"
                    style={{ transform: tab === 'pagados' ? 'translateX(calc(100% + 4px))' : 'none' }}
                />
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={tab === t.key}
                        onClick={() => setTab(t.key)}
                        className={`press relative min-h-11 rounded-xl text-sm font-black ${tab === t.key ? 'text-slate-900' : 'text-slate-500'}`}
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
                            <button type="button" onClick={() => setHowToPay(true)} className="press min-h-12 w-full rounded-2xl border border-slate-200 bg-white text-sm font-black text-slate-900">
                                Cómo pagar
                            </button>
                        )}
                    </>
                ) : (
                    <PaidList history={paidHistory} today={today} />
                )}
            </div>

            <div className="pt-2"><YearMonths months={months} year={year} /></div>

            {howToPay && <HowToPay onClose={() => setHowToPay(false)} />}
        </div>
    );
}
