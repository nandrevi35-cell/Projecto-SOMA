// Mensajes de cobro de estructura estable; la variación solo afecta el saludo.
import { money, safeInline, title } from '../messaging/message-catalog';

const GREETINGS = [
    'Hola, {name}.',
    '{name}, te compartimos el estado de tu cuenta.',
];

export type DayContext = 'day1' | 'day15' | 'other';

export interface DebtLine {
    concept: string;
    pending: number;
    fine: number;
    period?: string;
    dueShort?: string;        // ' (venc. dd/mm)', solo se usa junto al desglose de multa
    breakdownLine?: string;   // '   ↳ Multa: ...' (sin mes, se prefija al renderizar)
}

export interface BuildMessageArgs {
    firstName: string;
    items: DebtLine[];
    seed: number;
    groupName?: string;
    variant: number; // # de envíos previos este mes -> avanza la variante
}

const pick = <T,>(arr: T[], seed: number): T => arr[((seed % arr.length) + arr.length) % arr.length];

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const periodAbbr = (period: string): string => {
    const p = period?.split('-') || [];
    return p.length >= 2 ? (MESES[parseInt(p[1], 10) - 1] ?? p[1]) : (period || '');
};

// includeYear: el año se agrega una sola vez al final del grupo de meses.
const formatPeriods = (periods: string[]): string => {
    if (periods.length === 0) return '';
    const sorted = [...new Set(periods)].sort();
    const year = sorted[0].split('-')[0];
    if (sorted.some(p => p.split('-')[0] !== year)) return sorted.map(p => `${periodAbbr(p)} ${p.split('-')[0]}`).join(', ');
    const abbrs = sorted.map(periodAbbr);
    const nums = sorted.map(p => parseInt(p.split('-')[1] || '0', 10));
    const consecutive = nums.length >= 3 && nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
    const list = consecutive ? `${abbrs[0]}-${abbrs[abbrs.length - 1]}` : abbrs.join(', ');
    return `${list} ${year}`;
};

interface Group {
    concept: string;
    pending: number;
    fine: number;
    periods: string[];
}

/**
 * Agrupa TODOS los ítems (pago, multa fresca, multa arrastrada, informativos) por concepto en
 * UNA sola lista -- igual que el envío manual -- en vez de una lista separada por cada tipo.
 */
const renderDebtList = (items: DebtLine[]): { text: string; total: number } => {
    const groups = new Map<string, Group>();
    let total = 0;
    items.forEach(item => {
        if (!groups.has(item.concept)) {
            groups.set(item.concept, { concept: item.concept, pending: 0, fine: 0, periods: [] });
        }
        const g = groups.get(item.concept)!;
        g.pending += item.pending;
        g.fine += item.fine;
        if (item.period) g.periods.push(item.period);
        total += item.pending + item.fine;
    });

    let text = '';
    for (const g of groups.values()) {
        const periodsLabel = g.periods.length > 0 ? formatPeriods(g.periods) : '';
        const meta = periodsLabel;
        const metaStr = meta ? ` (${meta})` : '';
        const fineLabel = g.fine > 0 ? ` + ${money(g.fine)} multa` : '';
        text += `• ${safeInline(g.concept)}${metaStr}: ${money(g.pending)}${fineLabel}\n`;
        const dueDates = [...new Set(items.filter(i => i.concept === g.concept && i.dueShort).map(i => `${i.period ? periodAbbr(i.period) + ': ' : ''}${i.dueShort!.trim()}`))];
        if (dueDates.length) text += `   Vencimientos: ${dueDates.join('; ')}\n`;

    }
    return { text: text.trim(), total };
};

export interface FamilyContributor {
    label: string;        // nombre de pila; se ignora si es el único aportante del mensaje
    items: DebtLine[];
}

export interface BuildFamilyMessageArgs {
    groupName?: string;
    recipientFirstName: string;   // a quién se saluda (el dueño real del teléfono)
    contributors: FamilyContributor[]; // 1 = mensaje normal de una sola persona; 2+ = combinado
    seed: number;
    variant: number;
}

/**
 * Construye un mensaje por destinatario: estado, desglose, total y siguiente paso.
 * Si `contributors` trae más de una persona (ej. un jefe de familia que recibe además
 * las deudas de sus dependientes), cada bloque se etiqueta con el nombre de esa persona; si es
 * un solo aportante, no se agrega ninguna etiqueta (mensaje idéntico al de siempre).
 */
export function buildFamilyMessage(args: BuildFamilyMessageArgs): string {
    const { recipientFirstName, contributors } = args;
    const s = args.seed + args.variant;

    const greeting = pick(GREETINGS, s).replace('{name}', safeInline(recipientFirstName, 'socio'));

    let grandTotal = 0;
    let hasFine = false;
    const sections: string[] = [];
    const labeled = contributors.length > 1 || contributors.some(c => c.label !== recipientFirstName);
    for (const c of contributors) {
        const { text, total } = renderDebtList(c.items);
        if (!text) continue;
        grandTotal += total;
        if (c.items.some(i => i.fine > 0)) hasFine = true;
        sections.push(labeled ? `*${safeInline(c.label)}:*\n${text}` : text);
    }

    const blocks: string[] = [title('Valores pendientes')];
    if (args.groupName) blocks.push(`Grupo: ${safeInline(args.groupName)}`);
    blocks.push(greeting, labeled ? 'Pendientes por persona:' : 'Estos son tus valores pendientes registrados:');
    blocks.push(sections.join('\n\n'));
    blocks.push(`*Total pendiente: ${money(grandTotal)}*`);
    if (hasFine) blocks.push('🚨 El total incluye multas por mora. Consulta el desglose actualizado antes de pagar.');
    blocks.push('Revisa los vencimientos en SOMA. Si ya pagaste, envía tu comprobante; si algún valor no coincide, responde a este mensaje.');

    return blocks.join('\n\n').trim();
}

/**
 * Construye el mensaje de UNA sola persona (caso por defecto, sin enrutar a cabeza de
 * familia). Envoltorio delgado sobre buildFamilyMessage con un único aportante.
 */
export function buildConsolidatedMessage(args: BuildMessageArgs): string {
    return buildFamilyMessage({
        recipientFirstName: args.firstName,
        groupName: args.groupName,
        contributors: [{ label: args.firstName, items: args.items }],
        seed: args.seed,
        variant: args.variant,
    });
}

export interface BuildSuspendedDebtReminderArgs {
    firstName: string;
    totalPending: number;
    monthlyMinimum: number;
    monthName: string;
    seed: number;
}

export function buildSuspendedDebtReminderMessage(args: BuildSuspendedDebtReminderArgs): string {
    const { firstName, totalPending, monthlyMinimum, monthName } = args;
    const s = args.seed;

    const greeting = pick(GREETINGS, s).replace('{name}', safeInline(firstName, 'socio'));

    // No se enumeran las cuotas originales: para un socio suspendido el monto exigido
    // se recalcula cada mes con el saldo real y los meses que faltan hasta diciembre.
    // El mensaje comunica solo el mínimo exigido del mes y el saldo total.
    const body = `Para ${safeInline(monthName)}, el pago mínimo de regularización es *${money(monthlyMinimum)}*.\n\n`
        + `📌 *Saldo pendiente total: ${money(totalPending)}*\n`
        + `Este saldo no genera multas ni intereses por mora.\n\nRevisa tu cuenta en SOMA y envía el comprobante cuando pagues.`;

    return [title('Regularización de deuda'), greeting, body].join('\n\n').trim();
}
