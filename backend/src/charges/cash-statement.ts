// Estado de cuenta de la caja de un grupo, como la app del banco: cada entrada y salida de dinero
// con el saldo que dejó. Puro: recibe las entradas ya leídas y las ordena y acumula en centavos.
//
// Usa EXACTAMENTE las piezas del "Capital disponible" del Resumen (GeneralSummaryTab →
// computeMonthlyNet sobre getMonthlyMetrics): comprobantes del mes, menos préstamos entregados,
// más ingresos y menos salidas no oficiales (por su período), más lo devuelto de una salida (en el
// mes en que se devolvió), menos entregas del cierre (y su reversión de vuelta) y menos la gestión
// entregada a la administración cada mes (y su reversión de vuelta, docs/pago-de-gestion.md) y menos las
// multas que pasan al Fondo SOMA el día en que se cobraron (docs/multas-al-fondo-soma.md). El año arranca en
// 0 como el arrastre de esa tarjeta, así el saldo al cerrar cada mes es el mismo número.
//
// La multa que vino dentro de un pago va PEGADA a ese pago (`parentId`): queda justo después de él,
// con su mismo mes y día, para que se lea «entró $25 … de eso $3 de multa pasan al Fondo SOMA».

import { fromCents, toCents } from '../common/money';

export type CashEntryKind = 'payment' | 'loan' | 'movement_in' | 'movement_out' | 'movement_recovery' | 'closeout_payout' | 'closeout_reversal' | 'admin_fee_payout' | 'admin_fee_reversal' | 'soma_fines';

export interface CashEntryInput {
    id: string;
    kind: CashEntryKind;
    /** Mes al que la tarjeta del Resumen atribuye la entrada (AAAA-MM). */
    month: string;
    /** Día que se muestra (AAAA-MM-DD) y momento exacto, para ordenar dentro del mes. */
    day: string;
    at: string;
    /** Con signo: positivo entra a la caja, negativo sale. */
    amount: number | string;
    title: string;
    detail?: string | null;
    /** Id del movimiento no oficial, para poder abrirlo o devolverlo. */
    refId?: string | null;
    /** Id de la entrada a la que pertenece (la multa de un pago va pegada a ese pago). */
    parentId?: string | null;
}

export interface CashEntry extends Omit<CashEntryInput, 'amount'> {
    amount: number;
    balanceAfter: number;
}

export interface CashMonth {
    month: string;
    opening: number;
    closing: number;
    income: number;
    outflow: number;
}

const KIND_ORDER: Record<CashEntryKind, number> = {
    payment: 0, movement_in: 1, movement_recovery: 2, closeout_reversal: 3, admin_fee_reversal: 3, loan: 4, movement_out: 5, closeout_payout: 6, admin_fee_payout: 7, soma_fines: 8,
};

/**
 * Orden del estado de cuenta: por mes y momento; cada entrada pegada a otra (`parentId`) va justo
 * después de ella y toma su mes, día y momento. Si su entrada no está, va sola en su lugar.
 */
export function orderCashEntries<T extends CashEntryInput>(inputs: T[]): T[] {
    const ids = new Set(inputs.map((e) => e.id));
    const children = new Map<string, T[]>();
    const top: T[] = [];
    for (const entry of inputs) {
        if (entry.parentId && entry.parentId !== entry.id && ids.has(entry.parentId)) {
            const list = children.get(entry.parentId) ?? [];
            list.push(entry);
            children.set(entry.parentId, list);
        } else {
            top.push(entry);
        }
    }
    top.sort((a, b) =>
        a.month.localeCompare(b.month) || a.at.localeCompare(b.at) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.id.localeCompare(b.id));
    const out: T[] = [];
    for (const entry of top) {
        out.push(entry);
        const attached = (children.get(entry.id) ?? []).sort((a, b) => a.id.localeCompare(b.id));
        for (const child of attached) out.push({ ...child, month: entry.month, day: entry.day, at: entry.at });
    }
    return out;
}

export function buildCashStatement(inputs: CashEntryInput[], year: number) {
    const sorted = orderCashEntries(inputs);
    let balance = 0;
    const entries: CashEntry[] = sorted.map((entry) => {
        const cents = toCents(entry.amount);
        balance += cents;
        return { ...entry, amount: fromCents(cents), balanceAfter: fromCents(balance) };
    });

    const months: CashMonth[] = [];
    let running = 0;
    for (let m = 1; m <= 12; m++) {
        const month = `${year}-${String(m).padStart(2, '0')}`;
        const inMonth = entries.filter((e) => e.month === month);
        const income = inMonth.reduce((sum, e) => sum + Math.max(0, toCents(e.amount)), 0);
        const outflow = inMonth.reduce((sum, e) => sum + Math.max(0, -toCents(e.amount)), 0);
        const opening = running;
        running += income - outflow;
        months.push({ month, opening: fromCents(opening), closing: fromCents(running), income: fromCents(income), outflow: fromCents(outflow) });
    }
    return { year, entries, months, balance: fromCents(balance) };
}
