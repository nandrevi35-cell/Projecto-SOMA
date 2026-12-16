'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, Briefcase, Gift, HandCoins, Landmark, Minus, Plus, Search, Undo2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { BalanceChart } from '@/components/admin/personal/BalanceChart';
import { CASH_FILTERS, cashDays, cashMonthBreakdown, cashMonthSeries, type CashEntry, type CashFilter, type CashStatementData } from '@/lib/cashStatement';

// Estado de cuenta de la caja del grupo, como la app del banco: lo que pagan los socios, lo que
// sale para préstamos y los movimientos no oficiales, cada uno con el saldo que dejó. El saldo al
// cerrar el mes es el mismo "Capital disponible" de la tarjeta de arriba (mismo cálculo).

const money = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const fmt = (n: number) => (n < 0 ? `−${money.format(-n)}` : money.format(n));
const PREVIEW_ROWS = 12;
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('es-EC', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
const ecuadorToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const KIND_STYLE: Record<CashEntry['kind'], { icon: typeof Wallet; box: string }> = {
    payment: { icon: ArrowDownLeft, box: 'bg-emerald-50 text-emerald-700' },
    loan: { icon: HandCoins, box: 'bg-sky-50 text-sky-700' },
    movement_in: { icon: Plus, box: 'bg-teal-50 text-teal-700' },
    movement_out: { icon: ArrowUpRight, box: 'bg-rose-50 text-rose-700' },
    movement_recovery: { icon: Undo2, box: 'bg-emerald-50 text-emerald-700' },
    closeout_payout: { icon: Gift, box: 'bg-amber-50 text-amber-800' },
    closeout_reversal: { icon: Undo2, box: 'bg-amber-50 text-amber-800' },
    admin_fee_payout: { icon: Briefcase, box: 'bg-cyan-50 text-cyan-800' },
    admin_fee_reversal: { icon: Undo2, box: 'bg-cyan-50 text-cyan-800' },
    soma_fines: { icon: Landmark, box: 'bg-[#1E4D2B]/10 text-[#1E4D2B]' },
};

function MovementDialog({ type, groupId, month, onClose, onSaved }: { type: 'in' | 'out'; groupId: string; month: string; onClose: () => void; onSaved: () => void }) {
    const today = ecuadorToday();
    const lastDay = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
    const [amount, setAmount] = useState('');
    const [description, setDescription] = useState('');
    const [date, setDate] = useState(today.startsWith(month) ? today : lastDay < today ? lastDay : `${month}-01`);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const inflow = type === 'in';

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaving(true);
        setError('');
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/liquidity/movements`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                // Mediodía de Ecuador: el día elegido no cambia al guardarse en hora UTC.
                body: JSON.stringify({ type, amount: Number(amount), description: description.trim(), period: date.slice(0, 7), date: `${date}T17:00:00.000Z` }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || 'No se pudo registrar.');
            toast.success(inflow ? 'Ingreso registrado.' : 'Salida registrada.');
            onSaved();
            onClose();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : 'No se pudo registrar.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-950/60" onClick={() => !saving && onClose()} />
            <form onSubmit={submit} role="dialog" aria-modal="true" aria-label={inflow ? 'Registrar ingreso a la caja' : 'Registrar salida de la caja'} className="relative w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-2xl">
                <div>
                    <h3 className="font-display text-lg font-semibold text-[#13251A]">{inflow ? 'Ingreso a la caja' : 'Salida de la caja'}</h3>
                    <p className="mt-0.5 text-sm text-slate-500">{inflow ? 'Dinero que entra fuera de las cuotas y pagos (una rifa, una donación…).' : 'Dinero que sale fuera de los préstamos. Si te lo devuelven, regístralo en «Ver detalle y ajustes».'}</p>
                </div>
                <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600">Concepto</span>
                    <input required autoFocus maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={inflow ? 'Ej.: Rifa del grupo' : 'Ej.: Préstamo informal a Don Luis'} className="w-full rounded-xl px-3.5 py-2.5 text-base ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 sm:text-sm" />
                </label>
                <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold text-slate-600">Monto (USD)</span>
                        <input required type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" className="w-full rounded-xl px-3.5 py-2.5 text-base ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 sm:text-sm" />
                    </label>
                    <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold text-slate-600">Fecha</span>
                        <input required type="date" min={`${month}-01`} max={lastDay} value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-xl px-3.5 py-2.5 text-base ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 sm:text-sm" />
                    </label>
                </div>
                {error && <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
                <div className="flex justify-end gap-2">
                    <button type="button" onClick={onClose} disabled={saving} className="min-h-11 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancelar</button>
                    <button type="submit" disabled={saving} className={`min-h-11 rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-60 ${inflow ? 'bg-[#1E4D2B] hover:bg-[#245A33]' : 'bg-rose-700 hover:bg-rose-800'}`}>{saving ? 'Guardando…' : inflow ? 'Registrar ingreso' : 'Registrar salida'}</button>
                </div>
            </form>
        </div>
    );
}

export default function CashStatement({ groupId, monthIndex, year, refreshKey, onNavigate, onChanged }: {
    groupId: string;
    monthIndex: number;
    year: number;
    refreshKey: number;
    onNavigate: (dir: 'prev' | 'next') => void;
    onChanged: () => void;
}) {
    const [data, setData] = useState<CashStatementData | null>(null);
    const [error, setError] = useState('');
    const [filter, setFilter] = useState<CashFilter>('all');
    const [search, setSearch] = useState('');
    const [dialog, setDialog] = useState<'in' | 'out' | null>(null);
    const [expanded, setExpanded] = useState(false);
    const month = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

    useEffect(() => {
        let cancelled = false;
        setError('');
        fetch(`/api/admin/charges/group/${groupId}/cash-statement/${year}`, { cache: 'no-store' })
            .then(async (res) => {
                if (!res.ok) throw new Error('No se pudo cargar el estado de cuenta.');
                const next = (await res.json()) as CashStatementData;
                // Una respuesta sin meses ni entradas no debe tumbar el Resumen entero.
                if (!Array.isArray(next?.months) || !Array.isArray(next?.entries)) throw new Error('No se pudo cargar el estado de cuenta.');
                if (!cancelled) setData(next);
            })
            .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'No se pudo cargar.'); });
        return () => { cancelled = true; };
    }, [groupId, year, refreshKey]);

    const monthData = data?.months.find((m) => m.month === month) ?? null;
    const days = useMemo(() => (data ? cashDays(data.entries, month, filter, search) : []), [data, month, filter, search]);
    const series = useMemo(() => (data && monthData ? cashMonthSeries(data.entries, monthData) : []), [data, monthData]);
    const breakdown = useMemo(() => (data ? cashMonthBreakdown(data.entries, month) : null), [data, month]);
    const today = ecuadorToday();
    const currentMonth = today.startsWith(month);
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).toISOString().slice(0, 10);
    const count = days.reduce((sum, d) => sum + d.rows.length, 0);
    // Un mes con muchos pagos alargaría todo el Resumen: se muestran los primeros y el resto a pedido.
    const visibleDays = useMemo(() => {
        if (expanded) return days;
        let left = PREVIEW_ROWS;
        const out: typeof days = [];
        for (const d of days) {
            if (left <= 0) break;
            out.push({ ...d, rows: d.rows.slice(0, left) });
            left -= d.rows.length;
        }
        return out;
    }, [days, expanded]);

    return (
        <section aria-label="Estado de cuenta de la caja" className="min-w-0 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200">
            <div className="bg-[#1E4D2B] px-5 pb-4 pt-5 text-[#F6F5F0] sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C9A24A]">Estado de cuenta de la caja</p>
                        <div className="mt-1 flex items-center gap-1">
                            <button type="button" aria-label="Mes anterior" onClick={() => onNavigate('prev')} disabled={monthIndex === 0} className="flex h-11 w-11 items-center justify-center rounded-xl text-white/80 hover:bg-white/10 disabled:opacity-30"><ArrowLeft className="h-4 w-4" /></button>
                            <h3 className="font-display text-xl font-semibold tracking-tight">{MONTHS[monthIndex]} {year}</h3>
                            <button type="button" aria-label="Mes siguiente" onClick={() => onNavigate('next')} disabled={monthIndex === 11} className="flex h-11 w-11 items-center justify-center rounded-xl text-white/80 hover:bg-white/10 disabled:opacity-30"><ArrowRight className="h-4 w-4" /></button>
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button type="button" onClick={() => setDialog('in')} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#C9A24A] px-4 text-sm font-bold text-[#13251A] hover:bg-[#D6B25C]"><Plus className="h-4 w-4" /> Ingreso</button>
                        <button type="button" onClick={() => setDialog('out')} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white ring-1 ring-white/25 hover:bg-white/15"><Minus className="h-4 w-4" /> Salida</button>
                    </div>
                </div>

                {monthData && (
                    <>
                        <dl className="mt-4 grid grid-cols-2 gap-3">
                            <div>
                                <dt className="text-xs text-white/65">Saldo al empezar</dt>
                                <dd className="mt-0.5 text-lg font-semibold tabular-nums">{fmt(monthData.opening)}</dd>
                            </div>
                            <div className="text-right">
                                <dt className="text-xs text-white/65">{currentMonth ? 'Saldo hoy' : 'Saldo al cerrar'}</dt>
                                <dd className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white">{fmt(monthData.closing)}</dd>
                            </div>
                        </dl>
                        {series.length > 1 && (
                            <div className="mt-3">
                                <BalanceChart points={series} until={currentMonth ? today : lastDay} height={130} theme="dark"
                                    ariaLabel={`Saldo de la caja en ${MONTHS[monthIndex]}: empezó en ${fmt(monthData.opening)} y ${currentMonth ? 'hoy es' : 'cerró en'} ${fmt(monthData.closing)}.`} />
                            </div>
                        )}
                        {breakdown && (
                            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:flex sm:flex-wrap sm:gap-x-6">
                                <li className="flex items-center justify-between gap-2 sm:justify-start"><span className="text-white/70">Pagos de socios</span><strong className="tabular-nums text-[#9FD3AE]">+{fmt(breakdown.members)}</strong></li>
                                {breakdown.loans > 0 && <li className="flex items-center justify-between gap-2 sm:justify-start"><span className="text-white/70">Préstamos</span><strong className="tabular-nums text-[#F4B4BE]">−{fmt(breakdown.loans)}</strong></li>}
                                {(breakdown.unofficialIn > 0 || breakdown.unofficialOut > 0) && (
                                    <li className="col-span-2 flex items-center justify-between gap-2 sm:justify-start"><span className="text-white/70">No oficiales</span><strong className="tabular-nums">{[breakdown.unofficialIn > 0 && `+${fmt(breakdown.unofficialIn)}`, breakdown.unofficialOut > 0 && `−${fmt(breakdown.unofficialOut)}`].filter(Boolean).join(' / ')}</strong></li>
                                )}
                                {breakdown.adminFee !== 0 && (
                                    <li className="col-span-2 flex items-center justify-between gap-2 sm:justify-start"><span className="text-white/70">Gestión a la administración</span><strong className="tabular-nums text-[#F4B4BE]">−{fmt(breakdown.adminFee)}</strong></li>
                                )}
                                {breakdown.somaFines !== 0 && (
                                    <li className="col-span-2 flex items-center justify-between gap-2 sm:justify-start"><span className="text-white/70">Multas al Fondo SOMA</span><strong className="tabular-nums text-[#F4B4BE]">−{fmt(breakdown.somaFines)}</strong></li>
                                )}
                                {breakdown.closeout !== 0 && (
                                    <li className="col-span-2 flex items-center justify-between gap-2 sm:justify-start"><span className="text-white/70">Entregas del cierre</span><strong className="tabular-nums text-[#F4B4BE]">−{fmt(breakdown.closeout)}</strong></li>
                                )}
                            </ul>
                        )}
                    </>
                )}
            </div>

            <div className="space-y-3 border-b border-slate-100 px-5 py-3 sm:flex sm:items-center sm:gap-3 sm:space-y-0 sm:px-6">
                <div className="relative min-w-0 flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input aria-label="Buscar en el estado de cuenta" placeholder="Buscar socio o concepto" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-xl py-2.5 pl-10 pr-3.5 text-base ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 sm:text-sm" />
                </div>
                <div role="group" aria-label="Tipo de movimiento" className="-mx-5 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
                    {CASH_FILTERS.map((option) => (
                        <button key={option.value} type="button" aria-pressed={filter === option.value} onClick={() => setFilter(option.value)}
                            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition sm:min-h-9 ${filter === option.value ? 'bg-[#1E4D2B] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                            {option.label}
                        </button>
                    ))}
                </div>
            </div>

            {error ? (
                <p role="alert" className="px-6 py-10 text-center text-sm text-rose-700">{error}</p>
            ) : !data ? (
                <div className="animate-pulse space-y-3 p-6" aria-label="Cargando el estado de cuenta">{[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-xl bg-slate-100" />)}</div>
            ) : days.length ? (
                <>
                    {visibleDays.map((d) => (
                        <div key={d.day}>
                            <p className="bg-[#F6F5F0] px-5 py-2 text-xs font-semibold capitalize text-[#13251A]/70 sm:px-6">{dayLabel(d.day)}</p>
                            <ul className="divide-y divide-slate-100">
                                {d.rows.map((entry) => {
                                    const style = KIND_STYLE[entry.kind];
                                    const Icon = style.icon;
                                    const inflow = entry.amount >= 0;
                                    return (
                                        <li key={entry.id} className="px-5 py-3.5 sm:px-6">
                                            <div className="flex min-w-0 items-center gap-3">
                                                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${style.box}`}><Icon className="h-4 w-4" /></span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="break-words text-sm font-semibold text-slate-900">{entry.title}</p>
                                                    {entry.detail && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{entry.detail}</p>}
                                                </div>
                                                <div className="shrink-0 text-right">
                                                    <p className={`text-sm font-semibold tabular-nums ${inflow ? 'text-emerald-700' : 'text-rose-700'}`}>{inflow ? '+' : '−'}{money.format(Math.abs(entry.amount))}</p>
                                                    <p className="mt-0.5 text-xs tabular-nums text-slate-500">Saldo {fmt(entry.balanceAfter)}</p>
                                                </div>
                                            </div>
                                            {/* La multa de este pago, pegada debajo: sale de la caja al Fondo SOMA. */}
                                            {entry.attached.map((fine) => (
                                                <div key={fine.id} className="ml-[18px] mt-2 flex min-w-0 items-center gap-3 border-l-2 border-[#C9A24A]/60 py-1 pl-[26px]">
                                                    <Landmark aria-hidden className="h-3.5 w-3.5 shrink-0 text-[#1E4D2B]" />
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-xs font-semibold text-[#1E4D2B]">{fine.title}</p>
                                                        {fine.detail && <p className="text-xs text-slate-500">{fine.detail}</p>}
                                                    </div>
                                                    <div className="shrink-0 text-right">
                                                        <p className="text-xs font-semibold tabular-nums text-rose-700">−{money.format(Math.abs(fine.amount))}</p>
                                                        <p className="text-xs tabular-nums text-slate-500">Saldo {fmt(fine.balanceAfter)}</p>
                                                    </div>
                                                </div>
                                            ))}
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ))}
                    {!expanded && count > PREVIEW_ROWS && (
                        <button type="button" onClick={() => setExpanded(true)} className="min-h-11 w-full border-t border-slate-100 text-sm font-semibold text-[#1E4D2B] hover:bg-[#F6F5F0]">
                            Ver los {count} movimientos
                        </button>
                    )}
                    <p className="px-5 py-3 text-center text-xs text-slate-500 sm:px-6">
                        {count} {count === 1 ? 'movimiento' : 'movimientos'}{monthData && filter === 'all' && !search ? ` · el mes empezó con ${fmt(monthData.opening)}` : ''}
                    </p>
                </>
            ) : (
                <div className="flex flex-col items-center px-6 py-10 text-center">
                    <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><Wallet className="h-6 w-6" /></span>
                    <p className="font-semibold text-slate-700">Sin movimientos</p>
                    <p className="mt-1 max-w-sm text-sm text-slate-500">{data.entries.some((e) => e.month === month) ? 'Ningún movimiento coincide con el filtro.' : 'En este mes no entró ni salió dinero de la caja.'}</p>
                </div>
            )}

            {dialog && <MovementDialog type={dialog} groupId={groupId} month={month} onClose={() => setDialog(null)} onSaved={onChanged} />}
        </section>
    );
}
