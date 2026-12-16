// Estado de cuenta de la caja del grupo (respuesta de GET /charges/group/:id/cash-statement/:year).
// El backend ya ordena y acumula los saldos en centavos; acá solo se filtra, agrupa y resume el mes.

import { fromCents, toCents } from '@/utils/money';

export type CashEntryKind = 'payment' | 'loan' | 'movement_in' | 'movement_out' | 'movement_recovery' | 'closeout_payout' | 'closeout_reversal'
    | 'admin_fee_payout' | 'admin_fee_reversal' | 'soma_fines';

export interface CashEntry {
    id: string;
    kind: CashEntryKind;
    month: string;
    day: string;
    at: string;
    amount: number;
    balanceAfter: number;
    title: string;
    detail?: string | null;
    refId?: string | null;
}

export interface CashMonth { month: string; opening: number; closing: number; income: number; outflow: number }

export interface CashStatementData { year: number; entries: CashEntry[]; months: CashMonth[]; balance: number }

export type CashFilter = 'all' | 'members' | 'loans' | 'unofficial' | 'adminFee' | 'closeout';

export const CASH_FILTERS: { value: CashFilter; label: string }[] = [
    { value: 'all', label: 'Todos' },
    { value: 'members', label: 'Pagos de socios' },
    { value: 'loans', label: 'Préstamos' },
    { value: 'unofficial', label: 'No oficiales' },
    { value: 'adminFee', label: 'Gestión y SOMA' },
    { value: 'closeout', label: 'Cierre' },
];

export function matchesCashFilter(entry: CashEntry, filter: CashFilter): boolean {
    switch (filter) {
        case 'members': return entry.kind === 'payment';
        case 'loans': return entry.kind === 'loan';
        case 'unofficial': return entry.kind === 'movement_in' || entry.kind === 'movement_out' || entry.kind === 'movement_recovery';
        case 'adminFee': return entry.kind === 'admin_fee_payout' || entry.kind === 'admin_fee_reversal' || entry.kind === 'soma_fines';
        case 'closeout': return entry.kind === 'closeout_payout' || entry.kind === 'closeout_reversal';
        default: return true;
    }
}

/** Entradas del mes, del más reciente al más antiguo, agrupadas por día (como la app del banco). */
export function cashDays(entries: CashEntry[], month: string, filter: CashFilter = 'all', search = '') {
    const q = search.trim().toLocaleLowerCase('es');
    const rows = entries
        .filter((e) => e.month === month && matchesCashFilter(e, filter))
        .filter((e) => !q || `${e.title} ${e.detail ?? ''}`.toLocaleLowerCase('es').includes(q))
        .reverse();
    const days: { day: string; rows: CashEntry[] }[] = [];
    for (const row of rows) {
        const last = days.at(-1);
        if (last && last.day === row.day) last.rows.push(row);
        else days.push({ day: row.day, rows: [row] });
    }
    return days;
}

/** Saldo al cierre de cada día del mes, arrancando del saldo con que empezó (para la gráfica). */
export function cashMonthSeries(entries: CashEntry[], month: CashMonth) {
    const points = [{ date: `${month.month}-01`, balance: month.opening }];
    for (const entry of entries) {
        if (entry.month !== month.month) continue;
        const last = points.at(-1)!;
        if (points.length > 1 && last.date === entry.day) last.balance = entry.balanceAfter;
        else points.push({ date: entry.day, balance: entry.balanceAfter });
    }
    return points;
}

/** Cuánto entró y salió del mes por tipo, para el resumen de arriba. */
export function cashMonthBreakdown(entries: CashEntry[], month: string) {
    const sum = (kinds: CashEntryKind[]) => fromCents(entries
        .filter((e) => e.month === month && kinds.includes(e.kind))
        .reduce((total, e) => total + Math.abs(toCents(e.amount)), 0));
    return {
        members: sum(['payment']),
        loans: sum(['loan']),
        unofficialIn: sum(['movement_in', 'movement_recovery']),
        unofficialOut: sum(['movement_out']),
        closeout: fromCents(toCents(sum(['closeout_payout'])) - toCents(sum(['closeout_reversal']))),
        // Gestión entregada a la administración (docs/pago-de-gestion.md), neta de reversiones.
        adminFee: fromCents(toCents(sum(['admin_fee_payout'])) - toCents(sum(['admin_fee_reversal']))),
        // Multas que pasan al Fondo SOMA (docs/multas-al-fondo-soma.md).
        somaFines: sum(['soma_fines']),
    };
}
