import { roundMoney } from '@/utils/money';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ChevronRight, Search, Users } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import { calculateFine, checkOverdue, computeLoanSplit } from '@/utils/financialUtils';
import { loanBorderColor } from './loanColor';
import CellDetailPopover from './CellDetailPopover';
import { formatMemberName } from '@/lib/memberName';

// Estado agregado de una celda (miembro × mes) para un conjunto de tipos de cargo.
type CellStatus = 'paid' | 'partial' | 'pending' | 'overdue' | 'none';

interface CellData {
    status: CellStatus;
    paid: number;      // dinero cobrado hacia la base (sin multa)
    total: number;     // monto total de los cargos del mes (base)
    pending: number;   // base pendiente (sin multa)
    finePaid: number;  // multa YA cobrada (histórico, de fee.fine_amount)
    fineLive: number;  // multa viva por cobrar (pendientes vencidos)
    count: number;     // nº de cargos en la celda
    loanIds: string[]; // loan_id(s) presentes en la celda (para color por préstamo)
}

interface AnnualMatrixProps {
    cycleYear?: number;
    members: any[];              // roster (group.members)
    fees: Fee[];                 // todos los cargos de todos los periodos
    chargeTypes: string[];       // tipos que incluye esta matriz
    groupConfig: any;
    currentTime: Date;
    loans?: any[];               // para calcular la base de multa de préstamos (interés)
    getAvatarColor: (first: string, last: string) => string;
    onSelectMember?: (memberId: string) => void;
    // Etiqueta del concepto (para el encabezado del detalle de celda).
    conceptLabel?: string;
    // Tiñe la banda izquierda de cada celda según su loan_id (matriz de Préstamos):
    // los préstamos secuenciales del socio se leen como bandas de color distintas.
    loanColoring?: boolean;
}

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const STATUS_STYLES: Record<CellStatus, { cell: string; dot: string; label: string }> = {
    paid: { cell: 'bg-emerald-50 text-emerald-700 border-emerald-100', dot: 'bg-emerald-500', label: 'Pagado' },
    partial: { cell: 'bg-amber-50 text-amber-700 border-amber-100', dot: 'bg-amber-500', label: 'Parcial' },
    pending: { cell: 'bg-slate-50 text-slate-400 border-slate-100', dot: 'bg-slate-300', label: 'Pendiente' },
    overdue: { cell: 'bg-rose-50 text-rose-700 border-rose-100', dot: 'bg-rose-500', label: 'Vencido' },
    none: { cell: 'bg-transparent text-slate-200 border-transparent', dot: 'bg-slate-200', label: 'Sin cargo' },
};

const loanIdOf = (fee: Fee): string | undefined =>
    (fee as any).loan_id || fee.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1] || undefined;

export default function AnnualMatrix({
    members,
    fees,
    chargeTypes,
    groupConfig,
    currentTime,
    loans = [],
    getAvatarColor,
    onSelectMember,
    conceptLabel = 'Concepto',
    loanColoring = false,
    cycleYear,
}: AnnualMatrixProps) {
    const year = cycleYear ?? currentTime.getFullYear();
    const [search, setSearch] = useState('');
    const [mobileMonth, setMobileMonth] = useState(currentTime.getMonth());
    const monthStripRef = useRef<HTMLDivElement>(null);
    // Centra el mes elegido en la fila de chips (solo desplazamiento horizontal de la fila).
    useEffect(() => {
        const strip = monthStripRef.current;
        const chip = strip?.children[mobileMonth] as HTMLElement | undefined;
        if (strip && chip) strip.scrollLeft = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
    }, [mobileMonth]);
    // Celda seleccionada -> popover de detalle (Fase 2).
    const [detail, setDetail] = useState<{ memberId: string; memberName: string; monthIndex: number; year: number } | null>(null);

    const typeSet = useMemo(() => new Set(chargeTypes), [chargeTypes]);

    const loansMap = useMemo(() => new Map(loans.map((l: any) => [l.id, l])), [loans]);
    const userActiveLoanMap = useMemo(() => {
        const m = new Map();
        loans.forEach((l: any) => {
            if (l.status === 'active' || l.status === 'approved') m.set(l.user_id, l);
        });
        return m;
    }, [loans]);

    const fineBaseFor = (fee: Fee): number => {
        const amount = Number(fee.amount);
        if (fee.type === 'loan_payment' || fee.type === 'loan_interest') {
            const loanId = loanIdOf(fee);
            const loan = loanId ? loansMap.get(loanId) : userActiveLoanMap.get(fee.user_id);
            if (loan && Number(loan.amount) > 0) return computeLoanSplit(loan).interestPerMonth;
        }
        return amount;
    };

    const emptyCells = (): CellData[] =>
        Array.from({ length: 12 }, () => ({ status: 'none' as CellStatus, paid: 0, total: 0, pending: 0, finePaid: 0, fineLive: 0, count: 0, loanIds: [] }));

    // Pivote: memberId -> [12 celdas]
    const matrix = useMemo(() => {
        const byMember = new Map<string, CellData[]>();
        const ensure = (id: string) => {
            if (!byMember.has(id)) byMember.set(id, emptyCells());
            return byMember.get(id)!;
        };

        fees.forEach((fee) => {
            if (!typeSet.has(fee.type)) return;
            if (!fee.period) return;
            // extra_activity guarda el periodo con sufijo (ej. '2026-04:ea_abc') -> recorta ':...'.
            const basePeriod = fee.period.split(':')[0];
            const [pyStr, pmStr] = basePeriod.split('-');
            const py = Number(pyStr);
            const pm = Number(pmStr);
            if (py !== year || !pm || pm < 1 || pm > 12) return;

            const cell = ensure(fee.user_id)[pm - 1];
            const amount = Number(fee.amount);

            // Cargo type='fine' = multa CONGELADA como cargo aparte (ej. cuota omitida vía
            // Suspensión). No tiene base propia: su monto ES la multa. Se muestra como multa,
            // no como aporte/base, para que no quede invisible en la matriz.
            if (fee.type === 'fine') {
                cell.count += 1;
                const paid = Math.min(amount, Number(fee.paid_amount || 0));
                cell.finePaid += paid;
                if (fee.status !== 'paid') cell.fineLive += Math.max(0, amount - paid);
                return;
            }

            // paid_amount puede incluir la multa cobrada (fine_amount) y/o multa preservada
            // de un reclamo de ahorro -> restarla para que "pagado" sea solo base.
            const finePaid = Number(fee.fine_amount || 0);
            // Si el sistema ya marcó el cargo como 'paid', su base está cubierta: una cuota
            // de préstamo puede quedar mal repartida entre capital/interés (capital
            // sobrepagado y el interés corto), pero a nivel cuota el dinero está completo.
            // Respetar el status evita mostrar un "Falta $X" fantasma en un pago completo.
            const isPaid = fee.status === 'paid';
            const paidBase = isPaid ? amount : Math.max(0, Number(fee.paid_amount || 0) - finePaid);
            const pendingBase = isPaid ? 0 : Math.max(0, amount - paidBase);

            // Multa viva: solo pendientes vencidos (checkOverdue excluye pagados/adminFee/etc).
            let fineLive = 0;
            if (checkOverdue(fee, currentTime)) {
                fineLive = calculateFine(fineBaseFor(fee), new Date(fee.due_date), fee.type, fee.rules_config ?? groupConfig, currentTime);
            }

            cell.count += 1;
            cell.total += amount;
            cell.paid += Math.max(0, paidBase);
            cell.pending += pendingBase;
            cell.finePaid += finePaid;
            cell.fineLive += fineLive;
            const lid = loanIdOf(fee);
            if (lid && !cell.loanIds.includes(lid)) cell.loanIds.push(lid);
        });

        // Estado agregado por celda (una multa viva/pendiente cuenta como no-saldado).
        byMember.forEach((cells) => {
            cells.forEach((cell) => {
                if (cell.count === 0) { cell.status = 'none'; return; }
                if (cell.pending <= 0.009 && cell.fineLive <= 0.009) { cell.status = 'paid'; return; }
                if (cell.fineLive > 0) { cell.status = 'overdue'; return; }
                if (cell.paid > 0.009) { cell.status = 'partial'; return; }
                cell.status = 'pending';
            });
        });

        return byMember;
    }, [fees, typeSet, year, currentTime, groupConfig, loansMap, userActiveLoanMap]);

    const rows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return members
            .map((m: any) => {
                const id = m.user_id || m.id;
                const cells = matrix.get(id) || emptyCells();
                const totalPaid = cells.reduce((s, c) => s + c.paid, 0);
                const totalPending = cells.reduce((s, c) => s + c.pending + c.fineLive, 0);
                const totalFine = cells.reduce((s, c) => s + c.finePaid, 0);
                const name = formatMemberName(m);
                return { id, first: m.first_name || '', last: m.last_name || '', name, cells, totalPaid, totalPending, totalFine };
            })
            .filter((r) => !q || r.name.toLowerCase().includes(q))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [members, matrix, search]);

    const monthTotals = useMemo(() => {
        const totals = Array.from({ length: 12 }, () => ({ paid: 0, fine: 0 }));
        rows.forEach((r) => r.cells.forEach((c, i) => { totals[i].paid += c.paid; totals[i].fine += c.finePaid; }));
        return totals;
    }, [rows]);

    const grandPaid = monthTotals.reduce((s, t) => s + t.paid, 0);
    const grandFines = monthTotals.reduce((s, t) => s + t.fine, 0);

    // Formato: entero si es monto redondo, 2 decimales si hay centavos (ej. Gestión $0.50).
    const fmt = (v: number): string => {
        const r = roundMoney(v);
        return Number.isInteger(r) ? r.toFixed(0) : r.toFixed(2);
    };

    // Celda "solo multa" = sin base propia (ej. multa congelada). Su valor mostrado es la multa.
    const isFineOnly = (c: CellData): boolean => c.total <= 0.009 && (c.finePaid + c.fineLive) > 0.009;

    // Valor mostrado en la celda: verde/ámbar = dinero cobrado; gris/rosa = adeudado.
    const cellValue = (c: CellData): number => {
        if (isFineOnly(c)) return c.finePaid + c.fineLive;
        if (c.status === 'paid' || c.status === 'partial') return c.paid;
        if (c.status === 'overdue') return c.pending + c.fineLive;
        return c.total; // pending -> lo que se debe pagar
    };

    return (
        <div className="flex flex-col gap-4">
            {/* Controls: año + búsqueda */}
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                <div className="hidden items-center gap-1.5 bg-slate-100 p-1 rounded-2xl sm:flex">
                    <span className="px-3 text-sm font-black text-slate-800 tabular-nums">{year}</span>
                </div>

                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl border border-emerald-100">
                        <span className="uppercase tracking-wider text-[10px] text-slate-400">Recaudado {year}</span>
                        <span className="text-sm font-black">${grandPaid.toFixed(2)}</span>
                        {grandFines > 0.009 && <span className="text-[10px] font-bold text-rose-500">+ ${grandFines.toFixed(2)} multas</span>}
                    </div>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Buscar miembro..."
                            aria-label="Buscar miembro"
                            className="w-full min-h-11 rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-4 text-base sm:min-h-0 sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 sm:w-56"
                        />
                    </div>
                </div>
            </div>

            {/* En móvil se consulta un mes a la vez; la matriz anual queda para escritorio. */}
            <div className="space-y-3 md:hidden">
                {/* Meses como chips: un toque para cambiar, sin abrir un selector. */}
                <div ref={monthStripRef} className="relative -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="tablist" aria-label="Mes a consultar">
                    {MONTHS.map((month, index) => (
                        <button
                            key={month}
                            type="button"
                            role="tab"
                            aria-selected={mobileMonth === index}
                            onClick={() => setMobileMonth(index)}
                            className={`min-h-11 min-w-12 shrink-0 rounded-xl px-3 text-sm font-bold ${mobileMonth === index ? 'bg-emerald-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600'}`}
                        >
                            {month}
                        </button>
                    ))}
                </div>
                <p className="text-sm text-slate-600">Recaudado en {MONTHS[mobileMonth]} {year}: <strong className="text-emerald-700">${fmt(monthTotals[mobileMonth].paid)}</strong></p>
                {rows.length === 0 && <p className="rounded-xl border border-slate-200 p-5 text-center text-sm text-slate-500">Sin miembros</p>}
                {rows.length > 0 && <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {rows.map(row => {
                    const cell = row.cells[mobileMonth];
                    const fine = cell.finePaid + cell.fineLive;
                    const fineOnly = isFineOnly(cell);
                    const label = fineOnly ? 'Multa' : STATUS_STYLES[cell.status].label;
                    const tone = fineOnly || cell.status === 'overdue' ? 'text-rose-700' : cell.status === 'paid' ? 'text-emerald-700' : cell.status === 'partial' ? 'text-amber-700' : 'text-slate-500';
                    return <li key={row.id} className="flex items-center gap-2 py-1 pl-3 pr-1">
                        <button type="button" onClick={() => onSelectMember?.(row.id)} className="min-h-11 min-w-0 flex-1 text-left">
                            <span className="block break-words text-sm font-bold capitalize leading-snug text-slate-900">{row.name.toLowerCase()}</span>
                            <span className={`flex items-center gap-1.5 text-xs font-semibold ${tone}`}><span className={`h-2 w-2 rounded-full ${fineOnly ? 'bg-rose-500' : STATUS_STYLES[cell.status].dot}`} aria-hidden="true" />{label}</span>
                        </button>
                        <div className="shrink-0 text-right">
                            <p className="font-mono text-base font-bold text-slate-900">{cell.status === 'none' ? '—' : `$${fmt(cellValue(cell))}`}</p>
                            {fine > 0 && !fineOnly && <p className="text-xs font-semibold text-rose-600">Multa ${fmt(fine)}</p>}
                        </div>
                        {cell.status !== 'none'
                            ? <button type="button" onClick={() => setDetail({ memberId: row.id, memberName: row.name, monthIndex: mobileMonth, year })} aria-label={`Ver detalle de ${row.name} en ${MONTHS[mobileMonth]}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-emerald-700 active:bg-emerald-50"><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
                            : <span className="h-11 w-11 shrink-0" aria-hidden="true" />}
                    </li>;
                })}
                </ul>}
            </div>
            {/* Matriz */}
            <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 md:block">
                <table className="w-full border-collapse text-sm">
                    <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                            <th className="sticky left-0 z-10 bg-slate-50 py-3 px-4 text-left text-[11px] font-black text-slate-400 uppercase tracking-widest min-w-[200px]">Miembro</th>
                            {MONTHS.map((mo) => (
                                <th key={mo} className="py-3 px-2 text-center text-[10px] font-black text-slate-400 uppercase tracking-wider min-w-[62px]">{mo}</th>
                            ))}
                            <th className="sticky right-0 z-10 bg-slate-50 py-3 px-3 text-center text-[10px] font-black text-slate-400 uppercase tracking-wider min-w-[84px] shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.1)]">Total</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                        {rows.length === 0 ? (
                            <tr>
                                <td colSpan={14} className="py-16 text-center text-slate-300">
                                    <div className="flex flex-col items-center gap-2 opacity-60">
                                        <Users className="w-10 h-10" />
                                        <span className="font-bold">Sin miembros</span>
                                    </div>
                                </td>
                            </tr>
                        ) : (
                            rows.map((r) => (
                                <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                                    <td className="sticky left-0 z-10 bg-white py-2.5 px-4">
                                        <button
                                            onClick={() => onSelectMember?.(r.id)}
                                            className="flex items-center gap-3 text-left w-full group/name"
                                        >
                                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-[11px] shadow-sm border border-white shrink-0 ${getAvatarColor(r.first, r.last)}`}>
                                                {r.first[0]}{r.last[0]}
                                            </div>
                                            <span className="font-bold text-slate-800 text-xs capitalize group-hover/name:text-emerald-600 transition-colors truncate max-w-[150px]">
                                                {r.name.toLowerCase()}
                                            </span>
                                        </button>
                                    </td>
                                    {r.cells.map((c, i) => {
                                        const fine = c.finePaid + c.fineLive;
                                        const fineOnly = isFineOnly(c);
                                        const cellStyle = fineOnly ? 'bg-rose-50 text-rose-700 border-rose-100' : STATUS_STYLES[c.status].cell;
                                        const label = fineOnly ? 'Multa' : STATUS_STYLES[c.status].label;
                                        const loanBorder = loanColoring && c.loanIds.length > 0 ? `border-l-4 ${loanBorderColor(c.loanIds[0])}` : '';
                                        const clickable = c.status !== 'none';
                                        return (
                                            <td key={i} className="py-2 px-1.5 text-center">
                                                {c.status === 'none' ? (
                                                    <span className="text-slate-200">·</span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        disabled={!clickable}
                                                        onClick={() => setDetail({ memberId: r.id, memberName: r.name, monthIndex: i, year })}
                                                        className={`mx-auto flex flex-col items-center min-w-[52px] px-2 py-1 rounded-lg border text-[11px] font-black tabular-nums transition-all ${cellStyle} ${loanBorder} ${clickable ? 'hover:brightness-95 hover:shadow-sm cursor-pointer active:scale-95' : 'cursor-default'} ${c.loanIds.length > 1 ? 'ring-1 ring-inset ring-slate-300' : ''}`}
                                                        title={`${label} — pagado $${c.paid.toFixed(2)} / total $${c.total.toFixed(2)}${fine > 0 ? ` · multa $${fine.toFixed(2)}` : ''}${c.loanIds.length > 1 ? ' · varios préstamos' : ''}`}
                                                    >
                                                        <span>${fmt(cellValue(c))}</span>
                                                        {fineOnly ? (
                                                            <span className="text-[8px] font-black text-rose-500 leading-none mt-0.5 uppercase">multa</span>
                                                        ) : fine > 0.009 ? (
                                                            <span className="text-[8px] font-bold text-rose-500 leading-none mt-0.5">+${fmt(fine)}</span>
                                                        ) : null}
                                                    </button>
                                                )}
                                            </td>
                                        );
                                    })}
                                    <td className="sticky right-0 z-10 bg-white py-2 px-3 text-center shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.1)]">
                                        <div className="flex flex-col items-center leading-tight">
                                            <span className="text-xs font-black text-emerald-700 tabular-nums">${fmt(r.totalPaid)}</span>
                                            {r.totalFine > 0.009 && (
                                                <span className="text-[9px] font-bold text-rose-400 tabular-nums">multa ${fmt(r.totalFine)}</span>
                                            )}
                                            {r.totalPending > 0.009 && (
                                                <span className="text-[10px] font-bold text-rose-500 tabular-nums">-${fmt(r.totalPending)}</span>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                    {rows.length > 0 && (
                        <tfoot>
                            <tr className="bg-slate-50 border-t-2 border-slate-200">
                                <td className="sticky left-0 z-10 bg-slate-50 py-2.5 px-4 text-[11px] font-black text-slate-400 uppercase tracking-widest">Recaudado</td>
                                {monthTotals.map((t, i) => (
                                    <td key={i} className="py-2 px-1.5 text-center text-[11px] font-black text-slate-600 tabular-nums">
                                        {t.paid > 0 ? `$${fmt(t.paid)}` : <span className="text-slate-300">·</span>}
                                    </td>
                                ))}
                                <td className="sticky right-0 z-10 py-2 px-3 text-center text-xs font-black text-emerald-700 tabular-nums bg-slate-100 shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.1)]">${fmt(grandPaid)}</td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>

            {/* Leyenda */}
            <div className="flex flex-wrap items-center gap-4 px-1">
                {(['paid', 'partial', 'pending', 'overdue'] as CellStatus[]).map((s) => (
                    <div key={s} className="flex items-center gap-1.5">
                        <span className={`w-2.5 h-2.5 rounded-full ${STATUS_STYLES[s].dot}`} />
                        <span className="text-[11px] font-bold text-slate-500">{STATUS_STYLES[s].label}</span>
                    </div>
                ))}
                <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-black text-rose-500">+$</span>
                    <span className="text-[11px] font-bold text-slate-500">Multa</span>
                </div>
                {loanColoring && (
                    <div className="flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-sm border-l-4 border-l-blue-500 bg-slate-100" />
                        <span className="text-[11px] font-bold text-slate-500">Color = préstamo</span>
                    </div>
                )}
                <span className="text-[11px] text-slate-400 ml-auto">
                    Clic en un pago → detalle y comprobante · clic en el nombre → registrar pago
                </span>
            </div>

            <CellDetailPopover
                isOpen={!!detail}
                onClose={() => setDetail(null)}
                memberId={detail?.memberId ?? null}
                memberName={detail?.memberName ?? ''}
                monthIndex={detail?.monthIndex ?? 0}
                year={detail?.year ?? year}
                fees={fees}
                chargeTypes={chargeTypes}
                conceptLabel={conceptLabel}
                groupConfig={groupConfig}
                currentTime={currentTime}
                loans={loans}
            />
        </div>
    );
}
