"use client";

import { ChevronRight, Search, Users } from 'lucide-react';
import { filterLedgers, ledgerMatches, type LedgerFilter, type MemberLedger } from '@/lib/annualCycle';
import { GROUP_COLORS, StackedBar, memberParts, money, PART_COLORS } from './cycleUi';

const FILTERS: { value: LedgerFilter; label: string }[] = [
    { value: 'all', label: 'Todos' },
    { value: 'pending', label: 'Por entregar' },
    { value: 'delivered', label: 'Entregados' },
    { value: 'debt', label: 'Con deuda' },
    { value: 'no-cumple', label: 'No cumplen' },
    { value: 'suspended', label: 'Suspendidos' },
];

export function MemberLedgerList({ members, filter, setFilter, search, setSearch, onOpen, frozen }: {
    members: MemberLedger[];
    filter: LedgerFilter;
    setFilter: (filter: LedgerFilter) => void;
    search: string;
    setSearch: (search: string) => void;
    onOpen: (member: MemberLedger) => void;
    frozen: boolean;
}) {
    const visible = filterLedgers(members, filter, search);
    const scale = Math.max(1, ...members.map(m => m.entitlement));
    return (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="space-y-4 border-b border-slate-200 p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h3 className="text-lg font-bold text-slate-950">Saldo de cada socio</h3>
                        <p className="mt-0.5 text-sm text-slate-500">Toca un socio para ver su recibo completo y {frozen ? 'registrar la entrega' : 'el mensaje que recibirá'}.</p>
                    </div>
                    <label className="relative w-full sm:w-64">
                        <span className="sr-only">Buscar socio</span>
                        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-slate-400" />
                        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar socio" className="min-h-10 w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm placeholder:text-slate-400 focus:outline-2 focus:outline-emerald-600" />
                    </label>
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar socios">
                    {FILTERS.map(f => {
                        const count = members.filter(m => ledgerMatches(m, f.value)).length;
                        if (f.value !== 'all' && count === 0) return null;
                        const active = filter === f.value;
                        return (
                            <button key={f.value} type="button" aria-pressed={active} onClick={() => setFilter(f.value)} className={`inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-emerald-700 ${active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'}`}>
                                {f.label}<span className={`rounded-full px-1.5 font-mono text-[10px] ${active ? 'bg-white/20' : 'bg-slate-100 text-slate-500'}`}>{count}</span>
                            </button>
                        );
                    })}
                </div>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500" aria-label="Colores de la barra">
                    {[['Cuotas', PART_COLORS.fee], ['Interés', PART_COLORS.interest], ['Agasajo', PART_COLORS.agasajo]].map(([label, color]) => (
                        <li key={label} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-sm" style={{ background: color }} />{label}</li>
                    ))}
                </ul>
            </div>

            <ul className="divide-y divide-slate-100">
                {visible.map(member => (
                    <li key={member.userId}>
                        <button type="button" onClick={() => onOpen(member)} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 text-left transition hover:bg-slate-50 focus-visible:bg-emerald-50 focus-visible:outline-none sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto_auto] sm:px-5">
                            <span className="min-w-0">
                                <span className="block truncate font-semibold capitalize text-slate-900">{member.fullName.toLocaleLowerCase('es')}</span>
                                <span className="mt-1 flex flex-wrap gap-1.5">
                                    {member.outcome === 'cumple' && <Badge color={GROUP_COLORS.cumplen}>Cumple mínimo</Badge>}
                                    {member.outcome === 'no-cumple' && <Badge color={GROUP_COLORS['no-cumplen']}>No cumple</Badge>}
                                    {member.status === 'suspended' && <Badge color="#be123c">Suspendido</Badge>}
                                    {member.outstandingDebt > 0.009 && <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">Debe {money(member.outstandingDebt)}</span>}
                                </span>
                            </span>
                            <span className="order-last col-span-2 sm:order-none sm:col-span-1">
                                <span className="block" style={{ width: `${Math.max(8, (member.entitlement / scale) * 100)}%` }}>
                                    <StackedBar parts={memberParts(member)} total={member.entitlement} height="h-2" label={`Recibo de ${member.fullName}`} />
                                </span>
                            </span>
                            <span className="text-right">
                                <span className="block font-mono text-base font-bold tabular-nums text-slate-950">{money(member.entitlement)}</span>
                                <Status member={member} />
                            </span>
                            <ChevronRight size={18} aria-hidden="true" className="hidden text-slate-300 sm:block" />
                        </button>
                    </li>
                ))}
            </ul>
            {visible.length === 0 && (
                <div className="flex flex-col items-center gap-2 p-10 text-center">
                    <Users size={24} aria-hidden="true" className="text-slate-300" />
                    <p className="text-sm font-medium text-slate-700">Ningún socio coincide.</p>
                    <button type="button" onClick={() => { setFilter('all'); setSearch(''); }} className="text-xs font-semibold text-emerald-700 hover:underline">Ver todos</button>
                </div>
            )}
            <p className="border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-[11px] text-slate-500">{visible.length} de {members.length} socios · {frozen ? 'montos fijados al aprobar' : 'vista previa, cambia con cada cobro'}</p>
        </div>
    );
}

function Badge({ color, children }: { color: string; children: React.ReactNode }) {
    return <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700"><span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: color }} />{children}</span>;
}

function Status({ member }: { member: MemberLedger }) {
    if (member.paymentStatus === 'paid') return <span className="text-xs font-bold text-emerald-700">Entregado ✓</span>;
    if (member.paymentStatus === 'partial') return <span className="text-xs font-bold text-amber-700">Faltan {money(member.remaining)}</span>;
    if (member.paymentStatus === 'none') return <span className="text-xs text-slate-400">Sin saldo</span>;
    return <span className="text-xs text-slate-500">Por entregar</span>;
}
