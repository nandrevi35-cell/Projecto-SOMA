// Mismo matrix de frases Y MISMA ESTRUCTURA que el envío manual (NotificationsPanel.tsx):
// un único mensaje con UNA sola lista de deuda agrupada por concepto, y un único seed para
// que todas las frases (saludo, intro, política, instrucción, cierre) mantengan el mismo tono.
// Nunca se arman bloques sueltos con tonos distintos pegados uno tras otro.

const GREETINGS = [
    "¡Hola {name}! Te saludamos de SOMA 🚀",
    "Hola {name}, esperamos que estés bien. Te escribimos de SOMA 👋",
    "Saludos {name}, un gusto saludarte. Te contactamos de SOMA ✨",
    "Buen día {name}, te escribimos de la administración de SOMA 💼",
    "¡Hola {name}! ¿Cómo vas? Te hablamos desde SOMA 📈",
    "Hola {name}, es un gusto saludarte de parte de SOMA 😊",
    "Qué tal {name}, te saludamos desde SOMA 🤝",
    "Hola {name}, te contactamos de SOMA para saludarte 👋",
    "¡Qué tal {name}! Recibe un saludo de parte de SOMA 🌟",
    "Hola {name}, te escribimos de SOMA con la información de este mes 📋",
];

const INTROS = [
    "Te recordamos tus valores pendientes acumulados a la fecha:",
    "Queríamos recordarte que tienes los siguientes valores pendientes por cancelar:",
    "Te compartimos el detalle de tus aportes y pagos que aún se encuentran pendientes:",
    "Por favor, revisa tus valores pendientes para estar al día con el grupo:",
    "Te enviamos el recordatorio de tus pagos acumulados por realizar:",
    "Adjuntamos el detalle de tus obligaciones pendientes según el registro actual:",
    "Te hacemos llegar el resumen de tus valores por cubrir en el grupo:",
    "Aquí tienes el desglose de tus pagos pendientes para tu revisión:",
    "Te enviamos esta información para que puedas estar al tanto de tus aportes:",
    "Es importante recordarte los valores que constan como pendientes a tu nombre:",
];

const POLICIES = [
    "*Aviso:* Los Aportes y Préstamos son de cumplimiento obligatorio hasta la fecha máxima designada. Otros rubros no generan multas.",
    "*Recordatorio:* La fecha límite es obligatoria para Aportes y Préstamos. Los demás valores no aplican recargos.",
    "*Nota:* Solo los Aportes y Préstamos tienen fecha tope obligatoria. Gestión o Agasajo no generan mora.",
    "*Importante:* Aportes y Préstamos deben pagarse puntualmente para evitar multas. Los demás valores están exentos.",
    "*Regla:* Los valores por Aporte y Préstamo son obligatorios hasta la fecha designada. El resto no genera multas.",
    "*Información:* No olvides que Aportes y Préstamos tienen prioridad y fecha tope obligatoria. Otros no tienen multa.",
    "*Atención:* Los pagos de Aportes/Préstamos son obligatorios por fecha. Otros conceptos no cargan multa.",
    "*Dato:* La puntualidad es obligatoria en Aportes y Préstamos. Gestión/Agasajo no generan recargos por mora.",
];

const INSTRUCTIONS = [
    "Por favor, recuerda realizar tu pago y reportarlo a la administración.",
    "Agradecemos tu compromiso. Estaremos atentos a tu aviso de pago.",
    "No olvides reportar tu transferencia o pago en efectivo a los encargados.",
    "Cualquier duda con los valores, estamos a las órdenes.",
    "Tu puntualidad ayuda al grupo. Por favor reporta tu pago al realizarlo.",
    "Favor confirmar tu pago con el administrador una vez realizado.",
    "Quedamos atentos a tu reporte de pago para actualizar el sistema.",
];

const FINE_INSTRUCTIONS = [
    "te informamos que se aplicó una multa por mora sobre los siguientes valores. Te recomendamos regularizar a la brevedad para evitar que la multa siga incrementando.",
    "queremos avisarte que tienes valores con multa por atraso en el pago. Mientras más pronto se regularice, menor será el recargo acumulado.",
    "se generó un recargo por mora en tu cuenta. Por favor acércate con la administración para coordinar el pago y evitar más recargos.",
];

const CLOSINGS = [
    "¡Muchas gracias! 🙌",
    "¡Saludos! 🤝",
    "¡Muchas gracias por tu apoyo! ✨",
    "¡Bonito día! ☀️",
    "SOMA.",
    "Cordialmente.",
    "¡Un saludo! ✅",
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
    count: number;
    periods: string[];
    fineItems: DebtLine[];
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
            groups.set(item.concept, { concept: item.concept, pending: 0, fine: 0, count: 0, periods: [], fineItems: [] });
        }
        const g = groups.get(item.concept)!;
        g.pending += item.pending;
        g.fine += item.fine;
        g.count += 1;
        if (item.period) g.periods.push(item.period);
        if (item.fine > 0) g.fineItems.push(item);
        total += item.pending + item.fine;
    });

    let text = '';
    for (const g of groups.values()) {
        const periodsLabel = g.periods.length > 0 ? formatPeriods(g.periods) : '';
        const meta = [periodsLabel, g.count > 1 ? `${g.count} cuotas` : ''].filter(Boolean).join(' · ');
        const metaStr = meta ? ` (${meta})` : '';
        const fineLabel = g.fine > 0 ? ` + $${g.fine.toFixed(2)} multa` : '';
        text += `• ${g.concept}${metaStr}: $${g.pending.toFixed(2)}${fineLabel}\n`;

        g.fineItems.forEach(item => {
            if (!item.breakdownLine) return;
            const mes = item.period ? periodAbbr(item.period) : '';
            const label = `${mes}${item.dueShort || ''}`.trim();
            text += `${label ? item.breakdownLine.replace('↳ Multa', `↳ ${label}`) : item.breakdownLine}\n`;
        });
    }
    return { text: text.trim(), total };
};

export interface FamilyContributor {
    label: string;        // nombre de pila; se ignora si es el único aportante del mensaje
    items: DebtLine[];
}

export interface BuildFamilyMessageArgs {
    recipientFirstName: string;   // a quién se saluda (el dueño real del teléfono)
    contributors: FamilyContributor[]; // 1 = mensaje normal de una sola persona; 2+ = combinado
    seed: number;
    variant: number;
}

/**
 * Construye UN solo mensaje con la misma estructura fija que el envío manual: saludo, intro +
 * lista(s) de deuda + total + política + instrucción, una línea de aviso de multa (si aplica)
 * y cierre. Un único seed decide todas las frases para que suene como escrito por una sola
 * persona. Si `contributors` trae más de una persona (ej. un jefe de familia que recibe además
 * las deudas de sus dependientes), cada bloque se etiqueta con el nombre de esa persona; si es
 * un solo aportante, no se agrega ninguna etiqueta (mensaje idéntico al de siempre).
 */
export function buildFamilyMessage(args: BuildFamilyMessageArgs): string {
    const { recipientFirstName, contributors } = args;
    const s = args.seed + args.variant;

    const greeting = pick(GREETINGS, s).replace('{name}', recipientFirstName);
    const intro = pick(INTROS, s);
    const policy = pick(POLICIES, s);
    const instruction = pick(INSTRUCTIONS, s);
    const closing = pick(CLOSINGS, s);

    let grandTotal = 0;
    let hasFine = false;
    const sections: string[] = [];
    const labeled = contributors.length > 1;
    for (const c of contributors) {
        const { text, total } = renderDebtList(c.items);
        if (!text) continue;
        grandTotal += total;
        if (c.items.some(i => i.fine > 0)) hasFine = true;
        sections.push(labeled ? `*${c.label}:*\n${text}` : text);
    }

    const blocks: string[] = [greeting];
    blocks.push(`${intro}\n\n${sections.join('\n\n')}\n\n💰 *Total a pagar: $${grandTotal.toFixed(2)}*\n\n${policy}\n\n${instruction}`);
    if (hasFine) blocks.push(`🚨 ${pick(FINE_INSTRUCTIONS, s)}`);
    blocks.push(closing);

    return blocks.join('\n\n').trim();
}

/**
 * Construye el mensaje de UNA sola persona (caso por defecto, sin enrutar a cabeza de
 * familia). Envoltorio delgado sobre buildFamilyMessage con un único aportante.
 */
export function buildConsolidatedMessage(args: BuildMessageArgs): string {
    return buildFamilyMessage({
        recipientFirstName: args.firstName,
        contributors: [{ label: args.firstName, items: args.items }],
        seed: args.seed,
        variant: args.variant,
    });
}

// Recordatorio semanal de capital pendiente a socios SUSPENDIDOS (ver
// NotificationAutomationService.handleWeeklySuspendedDebtReminder). A propósito NO
// reusa buildFamilyMessage: sus POLICIES/FINE_INSTRUCTIONS hablan de multas por mora,
// pero el capital de un socio suspendido nunca genera multa (checkOverdue lo excluye
// siempre) -- reutilizarlas mandaría un mensaje contradictorio.
const SUSPENDED_INTROS = [
    "Este es tu recordatorio semanal: sigues teniendo un saldo de capital pendiente con el grupo.",
    "Te escribimos con el recordatorio semanal de tu saldo pendiente por préstamo.",
    "Como cada semana, te recordamos el saldo de capital que aún tienes pendiente:",
    "Te compartimos el estado actual de tu saldo pendiente de préstamo:",
    "Aquí va tu recordatorio semanal del saldo que sigue pendiente:",
];

export interface SuspendedDebtInstallment {
    label: string;    // ej. "Capital 3/4"
    amount: number;   // saldo pendiente de esa cuota (ya puede ser un pago parcial)
    dueShort: string; // ej. " -- vence 15/ago" (vacío si no aplica)
}

export interface BuildSuspendedDebtReminderArgs {
    firstName: string;
    installments: SuspendedDebtInstallment[];
    seed: number;
}

export function buildSuspendedDebtReminderMessage(args: BuildSuspendedDebtReminderArgs): string {
    const { firstName, installments } = args;
    const s = args.seed;

    const greeting = pick(GREETINGS, s).replace('{name}', firstName);
    const intro = pick(SUSPENDED_INTROS, s);
    const closing = pick(CLOSINGS, s);

    const total = installments.reduce((sum, i) => sum + i.amount, 0);
    const list = installments.map(i => `• ${i.label}: $${i.amount.toFixed(2)}${i.dueShort}`).join('\n');

    const body = `${intro}\n\n${list}\n\n📌 *Total pendiente: $${total.toFixed(2)}*\n`
        + `Este saldo es únicamente capital, por lo que no genera multa por mora.`;

    return [greeting, body, closing].join('\n\n').trim();
}
