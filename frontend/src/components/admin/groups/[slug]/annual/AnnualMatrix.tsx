import React, { useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Search, Users } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import { calculateFine, checkOverdue, computeLoanSplit } from '@/utils/financialUtils';

// Estado agregado de una celda (miembro × mes) para un conjunto de tipos de cargo.
type CellStatus = 'paid' | 'partial' | 'pending' | 'overdue' | 'none';

interface CellData {
    status: CellStatus;
    paid: number;      // dinero cobrado hacia la base (sin multa preservada)
    total: number;     // monto total de los cargos del mes
    pending: number;   // base pendiente + multa en vivo
    fine: number;      // multa en vivo (solo cargos vencidos)
    count: number;     // nº de cargos en la celda
}

interface AnnualMatrixProps {
    members: any[];              // roster (group.members)
    fees: Fee[];                 // todos los cargos de todos los periodos
    chargeTypes: string[];       // tipos que incluye esta matriz
    groupConfig: any;
    currentTime: Date;
    loans?: any[];               // para calcular la base de multa de préstamos (interés)
    getAvatarColor: (first: string, last: string) => string;
    onSelectMember?: (memberId: string) => void;
}

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const STATUS_STYLES: Record<CellStatus, { cell: string; dot: string; label: string }> = {
    paid: { cell: 'bg-emerald-50 text-emerald-700 border-emerald-100', dot: 'bg-emerald-500', label: 'Pagado' },
    partial: { cell: 'bg-amber-50 text-amber-700 border-amber-100', dot: 'bg-amber-500', label: 'Parcial' },
    pending: { cell: 'bg-slate-50 text-slate-500 border-slate-100', dot: 'bg-slate-300', label: 'Pendiente' },
    overdue: { cell: 'bg-rose-50 text-rose-700 border-rose-100', dot: 'bg-rose-500', label: 'Vencido' },
    none: { cell: 'bg-transparent text-slate-200 border-transparent', dot: 'bg-slate-200', label: 'Sin cargo' },
};

export default function AnnualMatrix({
    members,
    fees,
    chargeTypes,
    groupConfig,
    currentTime,
    loans = [],
    getAvatarColor,
    onSelectMember,
}: AnnualMatrixProps) {
    const [year, setYear] = useState<number>(currentTime.getFullYear());
    const [search, setSearch] = useState('');

    const typeSet = useMemo(() => new Set(chargeTypes), [chargeTypes]);

    // Mapas de préstamo para la base de multa (interés) -- mismo criterio que feesByMonth.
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
            const loanId = fee.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
            const loan = loanId ? loansMap.get(loanId) : userActiveLoanMap.get(fee.user_id);
            if (loan && Number(loan.amount) > 0) return computeLoanSplit(loan).interestPerMonth;
        }
        return amount;
    };

    // Pivote: memberId -> [12 celdas]
    const matrix = useMemo(() => {
        const byMember = new Map<string, CellData[]>();
        const ensure = (id: string) => {
            if (!byMember.has(id)) {
                byMember.set(id, Array.from({ length: 12 }, () => ({ status: 'none' as CellStatus, paid: 0, total: 0, pending: 0, fine: 0, count: 0 })));
            }
            return byMember.get(id)!;
        };

        fees.forEach((fee) => {
            if (!typeSet.has(fee.type)) return;
            if (!fee.period) return;
            // extra_activity guarda el periodo con sufijo (ej. '2026-04:ea_abc') -- se
            // recorta el ':...' para quedarse con 'YYYY-MM'. Inofensivo para el resto.
            const basePeriod = fee.period.split(':')[0];
            const [pyStr, pmStr] = basePeriod.split('-');
            const py = Number(pyStr);
            const pm = Number(pmStr);
            if (py !== year || !pm || pm < 1 || pm > 12) return;

            const cells = ensure(fee.user_id);
            const cell = cells[pm - 1];

            const amount = Number(fee.amount);
            // paid_amount puede incluir multa preservada de un reclamo de ahorro -> restarla
            // para no inflar "pagado" (mismo criterio que PagosTab / feesByMonth).
            const paidBase = Number(fee.paid_amount || 0) - Number(fee.fine_amount || 0);
            const pendingBase = Math.max(0, amount - paidBase);

            let fine = 0;
            if (checkOverdue(fee, currentTime)) {
                fine = calculateFine(fineBaseFor(fee), new Date(fee.due_date), fee.type, groupConfig, currentTime);
            }

            cell.count += 1;
            cell.total += amount;
            cell.paid += Math.max(0, paidBase);
            cell.pending += pendingBase + fine;
            cell.fine += fine;
        });

        // Estado agregado por celda
        byMember.forEach((cells) => {
            cells.forEach((cell) => {
                if (cell.count === 0) { cell.status = 'none'; return; }
                if (cell.pending <= 0.009) { cell.status = 'paid'; return; }
                if (cell.fine > 0) { cell.status = 'overdue'; return; }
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
                const cells = matrix.get(id) || Array.from({ length: 12 }, () => ({ status: 'none' as CellStatus, paid: 0, total: 0, pending: 0, fine: 0, count: 0 }));
                const totalPaid = cells.reduce((s, c) => s + c.paid, 0);
                const totalPending = cells.reduce((s, c) => s + c.pending, 0);
                const name = `${m.last_name || ''} ${m.second_last_name || ''} ${m.first_name || ''} ${m.middle_name || ''}`.replace(/\s+/g, ' ').trim();
                return { id, first: m.first_name || '', last: m.last_name || '', name, cells, totalPaid, totalPending };
            })
            .filter((r) => !q || r.name.toLowerCase().includes(q))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [members, matrix, search]);

    const monthTotals = useMemo(() => {
        const totals = Array.from({ length: 12 }, () => ({ paid: 0, pending: 0 }));
        rows.forEach((r) => r.cells.forEach((c, i) => { totals[i].paid += c.paid; totals[i].pending += c.pending; }));
        return totals;
    }, [rows]);

    const grandPaid = monthTotals.reduce((s, t) => s + t.paid, 0);

    return (
        <div className="flex flex-col gap-4">
            {/* Controls: año + búsqueda */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
                    <button onClick={() => setYear((y) => y - 1)} className="p-2 rounded-xl hover:bg-white text-slate-500 hover:text-slate-800 transition-all" title="Año anterior">
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-3 text-sm font-black text-slate-800 tabular-nums">{year}</span>
                    <button onClick={() => setYear((y) => y + 1)} className="p-2 rounded-xl hover:bg-white text-slate-500 hover:text-slate-800 transition-all" title="Año siguiente">
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>

                <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl border border-emerald-100">
                        <span className="uppercase tracking-wider text-[10px] text-slate-400">Recaudado {year}</span>
                        <span className="text-sm font-black">${grandPaid.toFixed(2)}</span>
                    </div>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Buscar miembro..."
                            className="pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400 w-56"
                        />
                    </div>
                </div>
            </div>

            {/* Matriz */}
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full border-collapse text-sm">
                    <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                            <th className="sticky left-0 z-10 bg-slate-50 py-3 px-4 text-left text-[11px] font-black text-slate-400 uppercase tracking-widest min-w-[200px]">Miembro</th>
                            {MONTHS.map((mo) => (
                                <th key={mo} className="py-3 px-2 text-center text-[10px] font-black text-slate-400 uppercase tracking-wider min-w-[58px]">{mo}</th>
                            ))}
                            <th className="py-3 px-3 text-center text-[10px] font-black text-slate-400 uppercase tracking-wider min-w-[80px]">Total</th>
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
                                        const st = STATUS_STYLES[c.status];
                                        return (
                                            <td key={i} className="py-2 px-1.5 text-center">
                                                {c.status === 'none' ? (
                                                    <span className="text-slate-200">·</span>
                                                ) : (
                                                    <div
                                                        className={`mx-auto w-fit min-w-[46px] px-2 py-1 rounded-lg border text-[11px] font-black tabular-nums ${st.cell}`}
                                                        title={`${st.label} — pagado $${c.paid.toFixed(2)} / total $${c.total.toFixed(2)}${c.fine > 0 ? ` · multa $${c.fine.toFixed(2)}` : ''}`}
                                                    >
                                                        ${(c.status === 'paid' ? c.paid : c.pending).toFixed(0)}
                                                    </div>
                                                )}
                                            </td>
                                        );
                                    })}
                                    <td className="py-2 px-3 text-center bg-slate-50/50">
                                        <div className="flex flex-col items-center leading-tight">
                                            <span className="text-xs font-black text-emerald-700 tabular-nums">${r.totalPaid.toFixed(0)}</span>
                                            {r.totalPending > 0.009 && (
                                                <span className="text-[10px] font-bold text-rose-500 tabular-nums">-${r.totalPending.toFixed(0)}</span>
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
                                        {t.paid > 0 ? `$${t.paid.toFixed(0)}` : <span className="text-slate-300">·</span>}
                                    </td>
                                ))}
                                <td className="py-2 px-3 text-center text-xs font-black text-emerald-700 tabular-nums bg-slate-100">${grandPaid.toFixed(0)}</td>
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
                <span className="text-[11px] text-slate-400 ml-auto">Clic en un miembro para registrar/ver su pago</span>
            </div>
        </div>
    );
}
