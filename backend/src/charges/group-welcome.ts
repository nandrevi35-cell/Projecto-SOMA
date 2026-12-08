// Bienvenida al ciclo por WhatsApp (docs/arranque-ciclo-2027.md). Puro: resume lo que el socio
// tiene por pagar en el grupo y arma el texto. Lo usan GroupWelcomeService para enviar y
// message-previews.ts para la galería.
import { ecDate, money, payToLine, safeInline, title, type PayTo } from '../messaging/message-catalog';
import { fromCents, toCents } from '../common/money';
import { ecuadorYMD } from '../notifications/fine-utils';
import { joinNames, noticeRoutes } from '../messaging/recipients';

/** Lo que guarda `modules_config.welcome`. Apagado salvo que la administración lo encienda. */
export function welcomeConfig(modulesConfig: unknown): { enabled: boolean } {
    const config = (modulesConfig ?? {}) as Record<string, Record<string, unknown> | undefined>;
    return { enabled: config.welcome?.enabled === true };
}

/** La bienvenida sale desde el 1 de enero del ciclo, de 8:30 a 20:00 de Ecuador (reloj real). */
export function welcomeWindowOpen(cycleYear: number, now: Date): boolean {
    const { y } = ecuadorYMD(now);
    if (y !== cycleYear) return false;
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value);
    const minutes = hour * 60 + minute;
    return minutes >= 8 * 60 + 30 && minutes < 20 * 60;
}

export interface WelcomeCharge {
    type: string;
    period: string;
    amount: number | string;
    paid_amount?: number | string | null;
    fine_amount?: number | string | null;
    due_date: Date | string;
    status: string;
}

export interface WelcomeConcept {
    type: string;
    label: string;
    /** Lo que falta de cada cargo; si todos piden lo mismo, ese monto (si no, null). */
    each: number | null;
    count: number;
    total: number;
    firstDue: string;
    lastDue: string;
}

export interface WelcomeSummary {
    /** Lo que vence en el primer mes con algo por pagar. */
    firstDue: string | null;
    firstDueItems: { label: string; short: string; amount: number }[];
    firstDueTotal: number;
    /**
     * Lo que ya se pide pero vence más adelante (el agasajo: período enero, vence el 12 de
     * abril). Se cobra desde su mes y se puede pagar en cualquiera hasta el vencimiento.
     */
    flexibleItems: { label: string; short: string; amount: number; from: string; until: string }[];
    concepts: WelcomeConcept[];
    total: number;
}

const LABELS: Record<string, string> = {
    fee: 'Cuota mensual',
    adminFee: 'Cuota de gestión',
    agasajo: 'Agasajo',
    loan_capital: 'Cuota de préstamo (lo prestado)',
    loan_interest: 'Cuota de préstamo (interés)',
    loan_payment: 'Cuota de préstamo',
    extra_activity: 'Actividad extra',
    fine: 'Multa por atraso',
};
/** Nombre corto para «cuota $20.00 y agasajo $20.00». */
const SHORT: Record<string, string> = {
    fee: 'cuota', adminFee: 'gestión', agasajo: 'agasajo', loan_capital: 'préstamo', loan_interest: 'interés del préstamo',
    loan_payment: 'préstamo', extra_activity: 'actividad', fine: 'multa',
};
const ORDER = ['fee', 'adminFee', 'agasajo', 'loan_capital', 'loan_interest', 'loan_payment', 'extra_activity', 'fine'];
const rank = (type: string) => (ORDER.includes(type) ? ORDER.indexOf(type) : ORDER.length);

/** Lo que falta de un cargo, sin multa (la multa de un pendiente se calcula aparte). */
const pendingCents = (c: WelcomeCharge) =>
    Math.max(0, toCents(Number(c.amount)) - Math.max(0, toCents(Number(c.paid_amount || 0)) - toCents(Number(c.fine_amount || 0))));

const monthKey = (due: Date | string) => {
    const { y, m } = ecuadorYMD(new Date(due));
    return y * 12 + m;
};
const periodKey = (period: string) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1;
/** Vence después del mes al que pertenece: se paga en partes o en cualquier mes hasta su vencimiento. */
const isFlexible = (c: WelcomeCharge) => /^\d{4}-\d{2}/.test(c.period || '') && monthKey(c.due_date) > periodKey(c.period);

/** Agrupa los cargos pendientes por concepto y separa lo del primer vencimiento. */
export function summarizeWelcomeCharges(charges: WelcomeCharge[]): WelcomeSummary {
    const open = charges
        .filter((c) => c.status !== 'paid' && pendingCents(c) > 0 && c.type !== 'extra_savings')
        .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
    if (!open.length) return { firstDue: null, firstDueItems: [], firstDueTotal: 0, flexibleItems: [], concepts: [], total: 0 };

    // El primer mes es el del primer vencimiento «normal»; lo flexible (agasajo) no lo decide.
    const fixed = open.filter((c) => !isFlexible(c));
    const firstMonth = monthKey((fixed[0] ?? open[0]).due_date);
    const first = fixed.filter((c) => monthKey(c.due_date) === firstMonth);
    const firstDue = first.length ? new Date(Math.max(...first.map((c) => new Date(c.due_date).getTime()))).toISOString() : null;
    const flexible = open.filter((c) => isFlexible(c) && periodKey(c.period) <= firstMonth);

    const byType = new Map<string, WelcomeCharge[]>();
    for (const c of open) byType.set(c.type, [...(byType.get(c.type) || []), c]);
    const concepts = [...byType.entries()]
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(([type, list]) => {
            const amounts = new Set(list.map(pendingCents));
            const total = list.reduce((sum, c) => sum + pendingCents(c), 0);
            return {
                type,
                label: LABELS[type] || 'Otro cargo',
                each: amounts.size === 1 ? fromCents([...amounts][0]) : null,
                count: list.length,
                total: fromCents(total),
                firstDue: new Date(list[0].due_date).toISOString(),
                lastDue: new Date(list[list.length - 1].due_date).toISOString(),
            };
        });
    return {
        firstDue,
        firstDueItems: first.map((c) => ({ label: LABELS[c.type] || 'Otro cargo', short: SHORT[c.type] || 'otro valor', amount: fromCents(pendingCents(c)) })),
        firstDueTotal: fromCents(first.reduce((sum, c) => sum + pendingCents(c), 0)),
        flexibleItems: flexible.map((c) => ({
            label: LABELS[c.type] || 'Otro cargo', short: SHORT[c.type] || 'otro valor', amount: fromCents(pendingCents(c)), from: c.period, until: new Date(c.due_date).toISOString(),
        })),
        concepts,
        total: fromCents(open.reduce((sum, c) => sum + pendingCents(c), 0)),
    };
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const monthOf = (iso: string) => MONTHS[ecuadorYMD(new Date(iso)).m];
const dayOf = (iso: string) => ecuadorYMD(new Date(iso)).day;

const conceptLine = (c: WelcomeConcept): string => {
    if (c.count === 1) return `• ${c.label}: ${money(c.total)}, hasta el ${ecDate(c.lastDue)}.`;
    const range = `de ${monthOf(c.firstDue)} a ${monthOf(c.lastDue)}`;
    const each = c.each !== null ? `${money(c.each)} al mes` : `${money(c.total)} en total`;
    return `• ${c.label}: ${each}, ${c.count} pagos (${range}), el día ${dayOf(c.firstDue)}.`;
};

/**
 * Lo que se pide desde el primer mes pero puede pagarse después (el agasajo), dicho como lo
 * explica la administración: «Si no puedes pagar el agasajo en enero, puedes hacerlo en
 * febrero, marzo o, a más tardar, el 12/04/2027.»
 */
export function flexibleNote(item: { short: string; from: string; until: string }, plural: boolean | string = false): string {
    const start = Number(item.from.slice(5, 7)) - 1;
    const end = ecuadorYMD(new Date(item.until)).m;
    const middle = MONTHS.slice(start + 1, end);
    const when = middle.length
        ? `en ${middle.length > 1 ? `${middle.slice(0, -1).join(', ')}, ${middle[middle.length - 1]}` : middle[0]} o, a más tardar, el ${ecDate(item.until)}`
        : `a más tardar el ${ecDate(item.until)}`;
    // `plural`: varias personas; un texto: el nombre de la única persona de la que se habla.
    if (typeof plural === 'string') return `Si ${plural} no puede pagar el ${item.short} en ${MONTHS[start]}, puede hacerlo ${when}.`;
    return plural
        ? `Si no pueden pagar el ${item.short} en ${MONTHS[start]}, pueden hacerlo ${when}.`
        : `Si no puedes pagar el ${item.short} en ${MONTHS[start]}, puedes hacerlo ${when}.`;
}

/** Una nota por cada valor flexible distinto (no una por persona). */
const flexibleNotes = (items: WelcomeSummary['flexibleItems'], plural: boolean | string): string[] => {
    const seen = new Map<string, WelcomeSummary['flexibleItems'][number]>();
    for (const item of items) seen.set(`${item.short}|${item.from}|${ecDate(item.until)}`, item);
    return [...seen.values()].map((item) => flexibleNote(item, plural));
};

/** Todo lo que se pide en el primer mes, el agasajo incluido (va en el total, no aparte). */
const firstMonthItems = (summary: WelcomeSummary) => [...summary.firstDueItems, ...summary.flexibleItems];
const firstMonthTotal = (summary: WelcomeSummary) => fromCents(firstMonthItems(summary).reduce((sum, i) => sum + toCents(i.amount), 0));
const firstMonthDate = (summary: WelcomeSummary) => summary.firstDue ?? summary.flexibleItems[0]?.until ?? null;

/** El día máximo de pago cambió respecto del ciclo anterior del socio (p. ej. del 15 al 12). */
export interface DueDayChange { from: number; to: number }

/** Aviso destacado del cambio de día de pago (decisión 2026-12-05: todo vence el día 12). */
export const dueDayChangeLine = (change: DueDayChange): string =>
    `*Cambio importante:* desde este ciclo, todos los pagos se hacen hasta el *día ${change.to}* de cada mes (antes era hasta el ${change.from}). Si pagas después de ese día, se cobra multa.`;

/** Bienvenida al ciclo, con lo que tiene por pagar. Sale una sola vez por socio y grupo. */
export function buildGroupWelcomeMessage(input: {
    firstName: string;
    groupName: string;
    summary: WelcomeSummary;
    /** Quien recibe el mensaje no es el socio: su responsable (familia o SOMA). */
    recipientName?: string | null;
    isSoma?: boolean;
    skipsDecember?: boolean;
    extraSavingsMin?: number | null;
    /** Solo a quien estuvo en el ciclo anterior con otro día de pago. */
    dueDayChange?: DueDayChange | null;
    /** Va seguido del PDF del ciclo: entonces no repite los valores del año. */
    hasDocument?: boolean;
    /** Cuenta del grupo para pagar, si está registrada. */
    payTo?: PayTo | null;
}): string {
    const { summary } = input;
    // Lo lee el jefe de familia o el responsable de SOMA: se habla del socio, no de «lo que tienes».
    const other = !!input.isSoma || !!input.recipientName;
    const who = input.isSoma ? 'SOMA' : safeInline(input.firstName, 'tu familiar');
    const greeting = input.isSoma
        ? `Hola, ${safeInline(input.recipientName || '', 'responsable')}. Te escribimos como responsable de SOMA, que ahorra en el grupo.`
        : input.recipientName
            ? `Hola, ${safeInline(input.recipientName, 'socio')}. Te escribimos por ${safeInline(input.firstName, 'tu familiar')}, que empieza el ciclo en el grupo.`
            : `Hola, ${safeInline(input.firstName, 'socio')}. Te damos la bienvenida al nuevo ciclo de ahorro.`;
    const parts = [title('Bienvenida al grupo'), `Grupo: ${safeInline(input.groupName)}`, greeting];
    if (input.dueDayChange) parts.push(dueDayChangeLine(input.dueDayChange));

    const date = firstMonthDate(summary);
    if (date) {
        parts.push([
            `*Para el ${ecDate(date)}:* ${money(firstMonthTotal(summary))}`,
            ...firstMonthItems(summary).map((item) => `• ${item.label}: ${money(item.amount)}`),
            ...flexibleNotes(summary.flexibleItems, other ? who : false),
        ].join('\n'));
    } else {
        parts.push(other ? `Por ahora ${who} no tiene valores por pagar en el grupo.` : 'Por ahora no tienes valores por pagar en el grupo.');
    }
    if (input.hasDocument) {
        // El PDF (ficha y reglamento) ya trae todos los valores del año: no se repiten aquí.
        parts.push('Enseguida te enviamos la ficha y el reglamento del grupo, con todos los valores del año.');
    } else {
        if (summary.concepts.length) parts.push([other ? `*Lo que ${who} tiene por pagar en el ciclo:*` : '*Lo que tienes por pagar en el ciclo:*', ...summary.concepts.map(conceptLine), `Total: ${money(summary.total)}`].join('\n'));
        if (input.skipsDecember) parts.push('En diciembre no hay cuota mensual: es el mes en que se entrega lo ahorrado.');
    }
    const account = payToLine(input.payTo);
    if (account) parts.push(account);
    parts.push('*Cómo pagar:* transfiere y envía la foto del comprobante a este número. SOMA lo registra y te confirma.');
    if (input.extraSavingsMin && !input.hasDocument) {
        parts.push(`*Ahorro extra:* si quieres ahorrar más, desde ${money(input.extraSavingsMin)}, envía el comprobante y escribe «ahorro extra».`);
    }
    parts.push(other
        ? `En la app ves lo que ${input.isSoma ? 'SOMA debe y lo que lleva' : `${who} debe y lo que lleva`} ahorrado: bancasoma.online`
        : 'En la app ves lo que debes y lo que llevas ahorrado: bancasoma.online');
    return parts.join('\n\n');
}

export interface WelcomePerson {
    firstName: string;
    /** Es quien lee el mensaje (el dueño del teléfono). */
    own: boolean;
    isSoma?: boolean;
    summary: WelcomeSummary;
}

const cycleLines = (summary: WelcomeSummary) => summary.concepts.map(conceptLine).join('\n');

/**
 * UNA bienvenida para quien responde por varias personas (jefe de familia con sus
 * dependientes, responsable de SOMA): lo del primer vencimiento de cada una y el ciclo una
 * sola vez si todas pagan lo mismo. Ver messaging/recipients.ts → groupByPhone.
 */
export function buildGroupWelcomeFamilyMessage(input: {
    recipientName: string;
    groupName: string;
    people: WelcomePerson[];
    skipsDecember?: boolean;
    extraSavingsMin?: number | null;
    dueDayChange?: DueDayChange | null;
    hasDocument?: boolean;
    payTo?: PayTo | null;
}): string {
    const label = (p: WelcomePerson) => (p.own ? 'Tú' : p.isSoma ? 'SOMA' : safeInline(p.firstName, 'Tu familiar'));
    const others = input.people.filter((p) => !p.own).map((p) => (p.isSoma ? 'SOMA (como su responsable)' : safeInline(p.firstName, 'tu familiar')));
    const hasOwn = input.people.some((p) => p.own);
    const name = safeInline(input.recipientName, 'socio');
    const greeting = hasOwn
        ? `Hola, ${name}. Te damos la bienvenida al nuevo ciclo de ahorro. Te escribimos también por ${joinNames(others)}, porque sus avisos te llegan a ti.`
        : `Hola, ${name}. Te escribimos por ${joinNames(others)}, que ${others.length === 1 ? 'empieza' : 'empiezan'} el ciclo en el grupo.`;
    const parts = [title('Bienvenida al grupo'), `Grupo: ${safeInline(input.groupName)}`, greeting];
    if (input.dueDayChange) parts.push(dueDayChangeLine(input.dueDayChange));

    // El primer mes de todos en un solo bloque: cada persona con su total y de qué se compone
    // (el agasajo incluido), y una nota de hasta cuándo se puede pagar el agasajo.
    const withDue = input.people.filter((p) => firstMonthDate(p.summary));
    const breakdown = (p: WelcomePerson) => joinNames(firstMonthItems(p.summary).map((i) => `${i.short} ${money(i.amount)}`));
    if (withDue.length) {
        const sameDate = new Set(withDue.map((p) => ecDate(firstMonthDate(p.summary)))).size === 1;
        const total = fromCents(withDue.reduce((sum, p) => sum + toCents(firstMonthTotal(p.summary)), 0));
        parts.push([
            ...(sameDate
                ? [`*Para el ${ecDate(firstMonthDate(withDue[0].summary))}:* ${money(total)} en total`,
                    ...withDue.map((p) => `• ${label(p)}: ${money(firstMonthTotal(p.summary))} (${breakdown(p)})`)]
                : ['*Primer pago de cada uno:*',
                    ...withDue.map((p) => `• ${label(p)}: ${money(firstMonthTotal(p.summary))} (${breakdown(p)}) para el ${ecDate(firstMonthDate(p.summary))}`)]),
            ...flexibleNotes(withDue.flatMap((p) => p.summary.flexibleItems), withDue.length > 1 || (withDue[0].own ? false : label(withDue[0]))),
        ].join('\n'));
    }
    const without = input.people.filter((p) => !p.summary.firstDue && !p.summary.flexibleItems.length);
    if (without.length) parts.push(`Por ahora sin valores por pagar: ${joinNames(without.map(label))}.`);
    if (input.hasDocument) {
        parts.push('Enseguida te enviamos la ficha y el reglamento del grupo, con todos los valores del año.');
    } else {
        const sameCycle = new Set(withDue.map((p) => `${cycleLines(p.summary)}|${p.summary.total}`)).size === 1;
        if (withDue.length && sameCycle) {
            parts.push([`*Lo que paga cada ${withDue.length === input.people.length ? 'uno' : 'persona'} en el ciclo:*`, cycleLines(withDue[0].summary), `Total por persona: ${money(withDue[0].summary.total)}`].join('\n'));
        } else {
            for (const p of withDue) parts.push([`*${label(p)} en el ciclo:*`, cycleLines(p.summary), `Total: ${money(p.summary.total)}`].join('\n'));
        }
        if (input.skipsDecember) parts.push('En diciembre no hay cuota mensual: es el mes en que se entrega lo ahorrado.');
    }
    const account = payToLine(input.payTo);
    if (account) parts.push(account);
    parts.push('*Cómo pagar:* transfiere y envía la foto del comprobante a este número. Si el pago es por otra persona o por varias, escríbelo en el mensaje (por ejemplo «cuota de Eva»). SOMA lo registra y te confirma.');
    if (input.extraSavingsMin && !input.hasDocument) {
        parts.push(`*Ahorro extra:* si quieres ahorrar más, desde ${money(input.extraSavingsMin)}, envía el comprobante y escribe «ahorro extra».`);
    }
    parts.push('En la app ven lo que deben y lo que llevan ahorrado: bancasoma.online');
    return parts.join('\n\n');
}

/**
 * A qué teléfono va la bienvenida de un socio, como los recordatorios (own / head_only / both).
 * `own`: el socio, saludado por su nombre; `head`: su jefe de familia, «te escribimos por…».
 * Un dependiente `head_only` que comparte el teléfono de su jefe recibe la versión para el jefe
 * en ese teléfono (antes no recibía nada: la rama propia lo excluía por head_only y la del
 * jefe por tener el mismo número). Con `both` y el mismo número, un solo mensaje propio.
 */
export function welcomeRecipients(input: { mode: string | null | undefined; own: string | null | undefined; head: string | null | undefined }): Array<'own' | 'head'> {
    return noticeRoutes(input);
}

/** Clave del PDF: uno por teléfono y grupo, aunque a ese teléfono le lleguen varias bienvenidas. */
export const welcomeDocumentKey = (groupId: string, phone: string): string =>
    `welcome-doc:${groupId}:${phone.replace(/\D/g, '')}`;

/** Texto que acompaña al PDF del ciclo (ficha y reglamento), justo después de la bienvenida. */
export function buildGroupWelcomeDocumentCaption(input: { groupName: string }): string {
    return [
        title('Ficha y reglamento del grupo'),
        `Grupo: ${safeInline(input.groupName)}`,
        'Aquí están los valores, las fechas, las multas con ejemplos y las reglas del grupo. Guárdalo para consultarlo cuando lo necesites.',
    ].join('\n\n');
}

/** Valida el PDF que sube la administración: tipo real, tamaño y nombre seguro. */
export function parseWelcomeDocument(input: { fileName: string; contentBase64: string }): { fileName: string; content: Buffer } {
    const b64 = String(input.contentBase64 || '');
    if (!b64 || b64.length > 7_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) {
        throw new Error('Archivo inválido o demasiado grande');
    }
    const content = Buffer.from(b64, 'base64');
    if (!content.length || content.length > 5 * 1024 * 1024) throw new Error('El PDF debe pesar hasta 5 MB');
    if (content.subarray(0, 5).toString() !== '%PDF-') throw new Error('El archivo no es un PDF');
    // Los caracteres de control se quitan a propósito: el nombre viaja en una cabecera HTTP.
    // eslint-disable-next-line no-control-regex
    const base = String(input.fileName || '').trim().replace(/[\\/\r\n\x00-\x1f]/g, '_').slice(0, 180) || 'SOMA';
    return { fileName: /\.pdf$/i.test(base) ? base : `${base}.pdf`, content };
}
