// Cuotas para un socio que entra tarde (docs/arranque-ciclo-2027.md): se copian de lo que
// ya tienen asignado los demás socios del grupo. Puro.

/** Solo las cuotas que se asignan a todos: cuota mensual, gestión y agasajo. */
export const COPYABLE_TYPES = ['fee', 'adminFee', 'agasajo'] as const;
const ORDER: string[] = [...COPYABLE_TYPES];

export interface TemplateSourceRow {
    user_id: string;
    type: string;
    period: string;
    amount: number | string;
    due_date: Date | string;
}

export interface ChargeTemplateItem {
    type: string;
    period: string;
    amount: number;
    dueDate: string;
    /** Cuántos socios tienen ese cargo. */
    members: number;
}

/**
 * Un cargo por tipo y mes, con el monto y el vencimiento que tiene la mayoría de los socios
 * (si alguno quedó distinto, no se copia la excepción).
 */
export function buildChargeTemplate(rows: TemplateSourceRow[]): ChargeTemplateItem[] {
    const groups = new Map<string, TemplateSourceRow[]>();
    for (const row of rows) {
        if (!(COPYABLE_TYPES as readonly string[]).includes(row.type)) continue;
        const key = `${row.type}|${row.period}`;
        groups.set(key, [...(groups.get(key) || []), row]);
    }
    const items: ChargeTemplateItem[] = [];
    for (const list of groups.values()) {
        const votes = new Map<string, { amount: number; dueDate: string; users: Set<string> }>();
        for (const row of list) {
            const amount = Number(row.amount);
            const dueDate = new Date(row.due_date).toISOString();
            const key = `${amount}|${dueDate}`;
            const vote = votes.get(key) || { amount, dueDate, users: new Set<string>() };
            vote.users.add(row.user_id);
            votes.set(key, vote);
        }
        const best = [...votes.values()].sort((a, b) => b.users.size - a.users.size || a.dueDate.localeCompare(b.dueDate))[0];
        items.push({
            type: list[0].type,
            period: list[0].period,
            amount: best.amount,
            dueDate: best.dueDate,
            members: new Set(list.map((r) => r.user_id)).size,
        });
    }
    return items.sort((a, b) => a.period.localeCompare(b.period) || ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
}
