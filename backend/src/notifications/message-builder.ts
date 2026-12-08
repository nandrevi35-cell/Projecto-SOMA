// Mensajes de cobro de estructura estable; la variación solo afecta el saludo.
import { money, safeInline, title, noticeGreeting, payToLine, readByOther, type NoticeReader, type PayTo } from '../messaging/message-catalog';
import type { FineConfig } from './fine-utils';

const GREETINGS = [
    'Hola, {name}.',
    '{name}, te compartimos lo que está pendiente.',
];

export type DayContext = 'day1' | 'day15' | 'other';

export interface DebtLine {
    concept: string;
    pending: number;
    fine: number;
    period?: string;
    dueShort?: string;        // fecha límite 'dd/mm' (hora Ecuador)
    fineDetail?: string;      // cómo salió la multa, en palabras (ver describeFine)
    fineGrowsDaily?: boolean; // la multa sube cada día de atraso (regla diaria)
}

export interface BuildMessageArgs {
    firstName: string;
    items: DebtLine[];
    seed: number;
    groupName?: string;
    variant: number; // # de envíos previos este mes -> avanza la variante
    payTo?: PayTo | null;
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
    const list = consecutive ? `${abbrs[0]}-${abbrs[abbrs.length - 1]}` : abbrs.length === 2 ? `${abbrs[0]} y ${abbrs[1]}` : abbrs.join(', ');
    return `${list} ${year}`;
};

const pct = (value: unknown): string => {
    const n = parseFloat(String(value)) || 0;
    return `${Number.isInteger(n) ? n : n.toFixed(1)} %`;
};
const daysLabel = (days: number): string => `${days} ${days === 1 ? 'día' : 'días'} de atraso`;

/**
 * Explica una multa en palabras para quien no conoce las reglas del grupo. Antes el
 * mensaje decía solo "+ $28.00 multa" y "consulta el desglose", sin decir de dónde salía.
 */
export function describeFine(base: number, days: number, config: FineConfig): string {
    switch (config.fineType || 'none') {
        case 'fixed':
            return `multa fija por pagar después de la fecha límite (${daysLabel(days)})`;
        case 'percentage_fixed':
            return `${pct(config.finePercentage)} de ${money(base)} por pagar después de la fecha límite`;
        case 'daily_simple':
            return `${daysLabel(days)} × ${pct(config.fineDailyPercentage)} diario de ${money(base)}`;
        case 'step_cumulative':
            return `${daysLabel(days)}: ${pct(config.fineInitialPercentage)} de ${money(base)} al pasar la fecha límite, más ${pct(config.fineDailyPercentageStep)} por cada día siguiente`;
        default:
            return daysLabel(days);
    }
}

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
        const own = items.filter(i => i.concept === g.concept);
        const periodsLabel = g.periods.length > 0 ? formatPeriods(g.periods) : '';
        const metaStr = periodsLabel ? ` · ${periodsLabel}` : '';
        const fineLabel = g.fine > 0 ? ` + ${money(g.fine)} de multa` : '';
        text += `• ${safeInline(g.concept)}${metaStr}: ${money(g.pending)}${fineLabel}\n`;
        // Fecha límite: una sola si todas coinciden; si no, por mes ("Sep 05/09 · Oct 05/10").
        const dues = [...new Map(own.filter(i => i.dueShort).map(i => [`${i.period}|${i.dueShort}`, i])).values()];
        const uniqueDates = [...new Set(dues.map(i => i.dueShort))];
        if (uniqueDates.length === 1) text += `   Fecha límite: ${uniqueDates[0]}\n`;
        else if (uniqueDates.length > 1) text += `   Fechas límite: ${dues.map(i => `${i.period ? periodAbbr(i.period) + ' ' : ''}${i.dueShort}`).join(' · ')}\n`;
        for (const i of own) {
            if (i.fine > 0 && i.fineDetail)
                text += `   Multa${i.period ? ` de ${periodAbbr(i.period)}` : ''}: ${money(i.fine)} (${i.fineDetail})\n`;
        }
    }
    return { text: text.trim(), total };
};

export interface FamilyContributor {
    label: string;        // nombre de pila; se ignora si es el único aportante del mensaje
    items: DebtLine[];
    /**
     * Es la deuda de quien lee el mensaje. Sin el campo se deduce de la etiqueta (igual al
     * nombre de quien lee, o «Tu cuenta»).
     */
    own?: boolean;
    /** La deuda es de SOMA y quien lee es su responsable. */
    isSoma?: boolean;
}

export interface BuildFamilyMessageArgs {
    groupName?: string;
    recipientFirstName: string;   // a quién se saluda (el dueño real del teléfono)
    contributors: FamilyContributor[]; // 1 = mensaje normal de una sola persona; 2+ = combinado
    seed: number;
    variant: number;
    /** Cuenta del grupo para pagar; si está registrada, el aviso la incluye. */
    payTo?: PayTo | null;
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

    // De quién es cada deuda. Antes el servicio etiquetaba la propia como «Tu cuenta» y eso
    // convertía TODOS los recordatorios de una sola persona en «lo que tiene por pagar cada
    // persona» + «*Tu cuenta:*».
    const isOwn = (c: FamilyContributor) => c.own ?? (c.label === recipientFirstName || c.label === 'Tu cuenta');
    const withDebt = contributors.filter(c => c.items.length > 0);
    const onlyOther = withDebt.length === 1 && !isOwn(withDebt[0]) ? withDebt[0] : null;
    const labeled = withDebt.length > 1;

    // Si solo trae la deuda de otra persona (jefe de familia, responsable de SOMA), se dice
    // por quién se escribe; antes le decía «te compartimos el estado de tu cuenta».
    const greeting = onlyOther
        ? noticeGreeting({ firstName: onlyOther.label, recipientName: recipientFirstName, isSoma: onlyOther.isSoma })
        : pick(GREETINGS, s).replace('{name}', safeInline(recipientFirstName, 'socio'));

    let grandTotal = 0;
    let fineCount = 0;
    let dailyFine = false;
    const sections: string[] = [];
    for (const c of withDebt) {
        const { text, total } = renderDebtList(c.items);
        if (!text) continue;
        grandTotal += total;
        fineCount += c.items.filter(i => i.fine > 0).length;
        if (c.items.some(i => i.fine > 0 && i.fineGrowsDaily)) dailyFine = true;
        const label = isOwn(c) ? 'Tu cuenta' : c.label;
        sections.push(labeled ? `*${safeInline(label)}:*\n${text}` : text);
    }

    const blocks: string[] = [title('Valores pendientes')];
    if (args.groupName) blocks.push(`Grupo: ${safeInline(args.groupName)}`);
    // «Esto es lo que…» vale para un valor o para varios (antes: «Estos son tus valores»
    // aunque hubiera uno solo).
    blocks.push(greeting, labeled
        ? 'Esto es lo que tiene por pagar cada persona:'
        : onlyOther
            ? `Esto es lo que tiene por pagar *${safeInline(onlyOther.label)}*:`
            : 'Esto es lo que tienes por pagar:');
    blocks.push(sections.join('\n\n'));
    blocks.push(`*Total pendiente: ${money(grandTotal)}*`);
    if (fineCount > 0) {
        const one = fineCount === 1;
        blocks.push(`⚠️ El total incluye ${one ? 'una multa' : 'multas'} por pagar después de la fecha límite.` +
            (dailyFine ? ` ${one ? 'Esa multa sube' : 'Esas multas suben'} cada día hasta que se pague.` : ''));
    }
    const account = payToLine(args.payTo);
    if (account) blocks.push(account);
    blocks.push(onlyOther
        ? 'Revisa el detalle en SOMA. Si ya se pagó, envía el comprobante; si algún valor no coincide, responde a este mensaje.'
        : 'Revisa el detalle en SOMA. Si ya pagaste, envía tu comprobante; si algún valor no coincide, responde a este mensaje.');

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
        payTo: args.payTo,
    });
}

export interface BuildSuspendedDebtReminderArgs extends NoticeReader {
    firstName: string;
    /** Todo lo que debe, multas incluidas (como la confirmación de pago de un suspendido). */
    totalPending: number;
    /** Parte de totalPending que son multas por atraso. */
    fineAmount?: number;
    /** Solo debe capital de préstamo, que nunca genera multa. */
    onlyCapital?: boolean;
    payTo?: PayTo | null;
    monthlyMinimum: number;
    monthName: string;
    seed: number;
}

export function buildSuspendedDebtReminderMessage(args: BuildSuspendedDebtReminderArgs): string {
    const { firstName, totalPending, monthlyMinimum, monthName } = args;
    const s = args.seed;

    const greeting = readByOther(args)
        ? noticeGreeting(args)
        : pick(GREETINGS, s).replace('{name}', safeInline(firstName, 'socio'));

    // No se enumeran las cuotas originales: para un socio suspendido el monto exigido
    // se recalcula cada mes con el saldo real y los meses que faltan hasta diciembre
    // (suspendedMonthlyMinimum). Se dice eso mismo, sin la palabra "regularización".
    // Lo lee el jefe de familia o el responsable de SOMA: se habla del socio, no de «tu cuenta».
    const other = readByOther(args);
    const who = safeInline(firstName, 'tu familiar');
    // Si el mínimo ya es todo lo que falta (diciembre, o un saldo chico), no hay «próximos
    // meses» de los que hablar.
    const lastMonth = monthlyMinimum >= totalPending - 0.004;
    return [
        title(other ? 'Deuda pendiente' : 'Tu deuda pendiente'),
        greeting,
        (other
            ? `La cuenta de ${who} en el grupo está suspendida y todavía debe *${money(totalPending)}*.`
            : `Tu cuenta en el grupo está suspendida y todavía debes *${money(totalPending)}*.`) +
            // Solo se dice que no genera multas si de verdad no hay ninguna.
            ((args.fineAmount ?? 0) > 0.004
                ? ` Incluye ${money(args.fineAmount ?? 0)} de multa por atraso.`
                : args.onlyCapital === false ? '' : ' Esta deuda no genera multas ni intereses.'),
        lastMonth
            ? `Para terminar de pagarla, este mes (${safeInline(monthName)}) ${other ? 'tiene que pagar' : 'paga'} *${money(totalPending)}*.`
            : `Para terminar de pagarla hasta diciembre, este mes (${safeInline(monthName)}) ${other ? 'tiene que pagar' : 'paga'} al menos *${money(monthlyMinimum)}*. Si ${other ? 'paga' : 'pagas'} más, el mínimo de los próximos meses baja.`,
        payToLine(args.payTo),
        `Cuando ${other ? 'pague' : 'pagues'}, envía la foto del comprobante a este número. Puedes ver ${other ? 'su' : 'tu'} saldo en SOMA.`,
    ].filter((line): line is string => !!line).join('\n\n').trim();
}
