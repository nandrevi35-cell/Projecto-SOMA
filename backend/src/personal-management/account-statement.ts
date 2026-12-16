// Estado de cuenta de la cuenta del banco del administrador (gestión personal, «Movimientos»): en esa
// cuenta vive su dinero propio Y la caja de los grupos que tiene vinculados (y, con «Multas al Fondo
// SOMA», ese fondo). Por eso el estado de cuenta muestra todo junto, como lo ve el banco: sus
// movimientos personales y cada pago, préstamo o salida de los grupos, con el saldo que dejó.
//
// La multa que pasa de la caja de un grupo al Fondo SOMA es un traspaso dentro de la misma cuenta:
// se muestra (pegada debajo del pago en que vino) pero no mueve el saldo. Así el saldo de la cuenta
// es dinero propio + caja de los grupos + Fondos de SOMA, el mismo «Total bajo gestión» del Resumen.
//
// Puro: recibe lo ya leído (los movimientos personales en su orden y las entradas de la caja de cada
// grupo en el suyo, `CashStatementService.allEntries`) y acumula en centavos.

import { fromCents, toCents } from '../common/money';
import type { CashEntryInput, CashEntryKind } from '../charges/cash-statement';

export interface AccountPersonalInput {
    id: string;
    /** AAAA-MM-DD */
    day: string;
    /** Con signo: positivo entra. */
    amount: number | string;
}

export interface AccountGroupInput {
    id: string;
    name: string;
    /** Entradas de la caja del grupo ya ordenadas (la multa justo después de su pago). */
    entries: CashEntryInput[];
}

export type AccountRow =
    | { id: string; source: 'personal'; transactionId: string; day: string; amount: number; balanceAfter: number }
    | {
        id: string; source: 'group'; groupId: string; groupName: string; kind: CashEntryKind; day: string;
        title: string; detail: string | null; amount: number; balanceAfter: number;
        /** Traspaso dentro de la cuenta (multa de la caja al Fondo SOMA): se ve, no mueve el saldo. */
        transfer: boolean;
        /** Fila a la que va pegada (la multa, a su pago). */
        parentId: string | null;
    };

export interface AccountStatement {
    month_start: number;
    month_end: number;
    /** Filas del mes, de la más reciente a la más antigua (una multa queda justo DEBAJO de su pago). */
    rows: AccountRow[];
}

export function buildAccountStatement(params: {
    openingBalance: number | string;
    personal: AccountPersonalInput[];
    groups: AccountGroupInput[];
    month: string;
}): AccountStatement {
    const { month } = params;
    type RowWithoutBalance = AccountRow extends infer R ? R extends AccountRow ? Omit<R, 'balanceAfter'> : never : never;
    type Item = { day: string; cents: number; row: RowWithoutBalance };
    const items: Item[] = [];
    // Los grupos primero dentro de cada día (así la gestión que sale de la caja precede al ingreso
    // personal que la recibe); el orden es estable, así cada lista conserva el suyo.
    for (const group of params.groups) {
        for (const entry of group.entries) {
            const transfer = entry.kind === 'soma_fines';
            const cents = toCents(entry.amount);
            items.push({
                day: entry.day,
                cents: transfer ? 0 : cents,
                row: {
                    id: `${group.id}:${entry.id}`, source: 'group', groupId: group.id, groupName: group.name, kind: entry.kind,
                    day: entry.day, title: entry.title, detail: entry.detail ?? null, amount: fromCents(cents), transfer,
                    parentId: entry.parentId ? `${group.id}:${entry.parentId}` : null,
                },
            });
        }
    }
    for (const t of params.personal) {
        const cents = toCents(t.amount);
        items.push({ day: t.day, cents, row: { id: `p:${t.id}`, source: 'personal', transactionId: t.id, day: t.day, amount: fromCents(cents) } });
    }
    items.sort((a, b) => a.day.localeCompare(b.day));

    let balance = toCents(params.openingBalance);
    let monthStart: number | null = null;
    const rows: AccountRow[] = [];
    for (const item of items) {
        const itemMonth = item.day.slice(0, 7);
        if (itemMonth >= month && monthStart === null) monthStart = balance;
        if (itemMonth > month) break;
        balance += item.cents;
        if (itemMonth === month) rows.push({ ...item.row, balanceAfter: fromCents(balance) });
    }
    const start = monthStart ?? balance;
    // Más reciente primero, pero la multa sigue DEBAJO de su pago: se invierte por bloques.
    const blocks: AccountRow[][] = [];
    for (const row of rows) {
        const parent = row.source === 'group' ? row.parentId : null;
        const last = blocks.at(-1);
        if (parent && last && last[0].id === parent) last.push(row);
        else blocks.push([row]);
    }
    return { month_start: fromCents(start), month_end: fromCents(balance), rows: blocks.reverse().flat() };
}
