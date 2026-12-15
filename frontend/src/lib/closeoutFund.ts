import { fromCents, toCents } from '@/utils/money';

/**
 * Fondo del cierre (docs/fondo-del-cierre.md): con el cierre aprobado, lo que le toca a cada socio
 * es su fondo. De él se descuentan valores pendientes y el resto se transfiere. Aquí, lo que pinta
 * la pantalla «Fondo de cada socio», en centavos para que las partes sumen exacto.
 */
export interface FundMemberInput {
    userId: string;
    fullName: string;
    entitlement: number;
    paid: number;
    remaining: number;
    outstandingDebt: number;
    fundDebited?: number;
}

export interface FundRow {
    userId: string;
    fullName: string;
    entitlement: number;
    /** Descontado para pagar valores pendientes. */
    debited: number;
    /** Entregado (transferencia, efectivo u otro). */
    delivered: number;
    /** Lo que sigue en su fondo. */
    balance: number;
    outstandingDebt: number;
    state: 'empty' | 'open' | 'done';
    /** Partes de la barra, en % del total (suman 100 cuando hay algo). */
    bar: { debited: number; delivered: number; balance: number };
}

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);

export function fundRows(members: FundMemberInput[]): FundRow[] {
    return members.map((member) => {
        const entitlement = toCents(member.entitlement);
        const debited = Math.min(toCents(member.fundDebited ?? 0), entitlement);
        const paid = toCents(member.paid);
        const delivered = Math.max(0, paid - debited);
        const balance = Math.max(0, toCents(member.remaining));
        return {
            userId: member.userId,
            fullName: member.fullName,
            entitlement: fromCents(entitlement),
            debited: fromCents(debited),
            delivered: fromCents(delivered),
            balance: fromCents(balance),
            outstandingDebt: member.outstandingDebt,
            state: entitlement === 0 ? 'empty' : balance === 0 ? 'done' : 'open',
            bar: { debited: pct(debited, entitlement), delivered: pct(delivered, entitlement), balance: pct(balance, entitlement) },
        };
    });
}

/** Totales del grupo: lo que suman los fondos, lo descontado, lo entregado y lo que falta transferir. */
export function fundTotals(rows: FundRow[]) {
    const sum = (key: 'entitlement' | 'debited' | 'delivered' | 'balance') => fromCents(rows.reduce((total, row) => total + toCents(row[key]), 0));
    return {
        entitlement: sum('entitlement'),
        debited: sum('debited'),
        delivered: sum('delivered'),
        balance: sum('balance'),
        pendingMembers: rows.filter((row) => row.state === 'open').length,
        doneMembers: rows.filter((row) => row.state === 'done').length,
    };
}

/** Qué valor es cada cargo, en las palabras del socio. */
const CONCEPT: Record<string, string> = {
    adminFee: 'Gestión',
    loan_capital: 'Préstamo (capital)',
    loan_interest: 'Préstamo (interés)',
    loan_payment: 'Cuota de préstamo',
    fine: 'Multa',
    extra_activity: 'Actividad',
};
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function fundChargeLabel(type: string, period: string): string {
    const month = MONTHS[Number(period.slice(5, 7)) - 1];
    return `${CONCEPT[type] ?? 'Valor'}${month ? ` de ${month}` : ''}`;
}
