// Cuotas para un socio que entra con el ciclo en marcha (docs/arranque-ciclo-2027.md). Puro:
// agrupa la plantilla que manda el backend por concepto para el modal y arma el cuerpo exacto.

export interface TemplateItem {
    type: string;
    period: string;
    amount: number;
    dueDate: string;
    members: number;
    alreadyHas: boolean;
}

export interface ConceptRow {
    type: string;
    label: string;
    items: TemplateItem[];
}

export const CONCEPT_LABELS: Record<string, string> = {
    fee: 'Cuota mensual',
    adminFee: 'Gestión',
    agasajo: 'Agasajo',
};
const ORDER = ['fee', 'adminFee', 'agasajo'];

export const itemKey = (item: { type: string; period: string }) => `${item.type}|${item.period}`;

/** Una fila por concepto, con sus meses en orden. */
export function groupTemplate(items: TemplateItem[]): ConceptRow[] {
    return ORDER
        .map((type) => ({ type, label: CONCEPT_LABELS[type], items: items.filter((i) => i.type === type).sort((a, b) => a.period.localeCompare(b.period)) }))
        .filter((row) => row.items.length > 0);
}

/** Por defecto se marca todo lo que el socio todavía no tiene. */
export function defaultSelection(items: TemplateItem[]): Set<string> {
    return new Set(items.filter((i) => !i.alreadyHas).map(itemKey));
}

/** Suma de lo elegido, en centavos para no arrastrar decimales. */
export function selectionTotal(items: TemplateItem[], selected: Set<string>): number {
    const cents = items.filter((i) => !i.alreadyHas && selected.has(itemKey(i))).reduce((sum, i) => sum + Math.round(Number(i.amount) * 100), 0);
    return cents / 100;
}

/** Solo { type, period } válidos: el backend rechaza cualquier campo de más. */
export function memberChargeItemsPayload(raw: unknown): { type: string; period: string }[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((i): i is { type: string; period: string } => !!i && typeof i === 'object'
            && ORDER.includes((i as { type?: unknown }).type as string)
            && typeof (i as { period?: unknown }).period === 'string'
            && /^\d{4}-(0[1-9]|1[0-2])$/.test((i as { period: string }).period))
        .map((i) => ({ type: i.type, period: i.period }));
}

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const shortMonth = (period: string) => MONTHS[Number(period.slice(5, 7)) - 1] ?? period;
