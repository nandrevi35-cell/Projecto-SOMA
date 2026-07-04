// Mismo "matrix" de frases que NotificationsPanel.tsx (frontend), portado al backend para que
// el cron de envío automático genere mensajes con la misma variedad que el envío manual.
// Cada envío avanza la variante (parámetro `variant`) para no repetir el mismo texto.

const GREETINGS = [
    "¡Hola {name}! Te saludamos de SOMA 🚀",
    "Hola {name}, esperamos que estés bien. Te escribimos de SOMA 👋",
    "Saludos {name}, un gusto saludarte. Te contactamos de SOMA ✨",
    "Buen día {name}, te escribimos de la administración de SOMA 💼",
    "¡Hola {name}! ¿Cómo vas? Te hablamos desde SOMA 📈",
    "Hola {name}, es un gusto saludarte de parte de SOMA 😊",
    "Estimado {name}, te saludamos desde SOMA 🤝",
    "Hola {name}, te contactamos de SOMA para saludarte 👋",
    "¡Qué tal {name}! Recibe un saludo de parte de SOMA 🌟",
    "Hola {name}, te escribimos de SOMA con la información de este mes 📋",
    "¡Hola {name}! Espero que todo marche bien 🙂 Te escribo de SOMA",
    "Buenas {name}, ¿cómo va todo? Te contacto de parte de SOMA",
    "Hola {name} 👋 Te escribe la administración de SOMA",
    "¡Qué tal {name}! Un saludo desde SOMA, espero te encuentres bien",
];

// Recordatorio suave (día 1, apertura de ciclo).
const PAYMENT_DAY1_INTROS = [
    "Te compartimos tus valores pendientes de este ciclo para que estés al día:",
    "Iniciando el mes, te recordamos los valores que tienes por cancelar:",
    "Para que lo tengas presente, estos son tus valores pendientes del mes:",
    "Te enviamos el recordatorio de tus pagos del ciclo para que los organices con calma:",
    "Aquí el detalle de lo que consta pendiente a tu nombre este mes:",
];

// Último día de pago (día 15): tono urgente.
const PAYMENT_DAY15_INTROS = [
    "*Hoy es el último día* para cancelar sin recargo. Estos son tus valores pendientes:",
    "*Último día de pago.* Hoy vence el plazo de los siguientes valores:",
    "Te recordamos que *hoy 15 se cierra el plazo* para pagar sin multa. Pendiente:",
    "*Atención:* hoy es la fecha máxima de pago de estos valores:",
    "Hoy es el *día límite*. Para evitar recargos, regulariza estos valores:",
];

// Aviso de que mañana empieza la mora (se añade al bloque del día 15).
const DAY15_MORA_WARNINGS = [
    "⚠️ A partir de *mañana* se aplica multa por mora sobre estos valores.",
    "⚠️ Desde mañana los valores no cancelados empezarán a generar multa.",
    "⚠️ Si no se cancela hoy, mañana comienza a correr el recargo por mora.",
];

// Multa recién generada (cargo del mes actual que acaba de vencer).
const FINE_FRESH_INTROS = [
    "se generó un *recargo por mora* sobre estos valores que vencieron:",
    "estos valores pasaron su fecha límite y ya tienen *multa por atraso*:",
    "te informamos que se aplicó una *multa* por no cancelar a tiempo estos valores:",
    "estos valores acaban de vencer y empezaron a generar *multa*:",
    "notamos que pasó la fecha tope de estos valores y ya cargan *mora*:",
];

// Multa arrastrada (cargo de un período anterior que sigue sin pagarse).
const FINE_CARRIED_INTROS = [
    "arrastras una *multa acumulada* de meses anteriores que sigue creciendo:",
    "estos valores vienen pendientes de períodos pasados y su *multa sigue aumentando*:",
    "tienes una *deuda con mora acumulada* de ciclos anteriores por regularizar:",
    "estos valores llevan varios meses pendientes y la *multa sigue subiendo*:",
    "queda una *mora que se sigue acumulando* de meses anteriores:",
];

const POLICIES = [
    "*Aviso:* Los Aportes y Préstamos son de cumplimiento obligatorio hasta la fecha máxima. Otros rubros no generan multas.",
    "*Recordatorio:* La fecha límite es obligatoria para Aportes y Préstamos. Los demás valores no aplican recargos.",
    "*Nota:* Solo los Aportes y Préstamos tienen fecha tope obligatoria. Gestión o Agasajo no generan mora.",
];

const INSTRUCTIONS = [
    "Por favor, recuerda realizar tu pago y reportarlo a la administración.",
    "Agradecemos tu compromiso. Estaremos atentos a tu aviso de pago.",
    "No olvides reportar tu transferencia o pago en efectivo a los encargados.",
];

const FINE_INSTRUCTIONS = [
    "Te recomendamos regularizar a la brevedad para evitar que la multa siga incrementando.",
    "Mientras más pronto se regularice, menor será el recargo acumulado. Quedamos atentos.",
    "Por favor acércate con la administración para coordinar el pago y evitar más recargos.",
];

const INFO_INTROS = [
    "También consta pendiente a tu nombre (sin multa, cuando puedas):",
    "Adicionalmente, tienes estos valores pendientes que no generan recargo:",
    "Para tu registro, estos otros valores siguen pendientes (sin mora):",
];

const CLOSINGS = [
    "¡Muchas gracias! 🙌",
    "¡Saludos! 🤝",
    "¡Muchas gracias por tu apoyo! ✨",
    "SOMA.",
    "Cordialmente.",
    "¡Gracias y bonito día! ☀️",
    "Quedamos atentos. ¡Un saludo!",
    "Cualquier cosa, aquí estamos. 🙌",
];

export interface DebtLine {
    concept: string;
    pending: number;
    fine: number;
    dueDateInfo: string;
    breakdownLine?: string;
}

export type DayContext = 'day1' | 'day15' | 'other';

export interface BuildMessageArgs {
    firstName: string;
    dayContext: DayContext;
    paymentItems: DebtLine[];   // Aporte/Préstamo aún no vencidos
    fineFresh: DebtLine[];      // Multa del período actual (recién vencida)
    fineCarried: DebtLine[];    // Multa arrastrada de períodos anteriores
    infoItems: DebtLine[];      // Gestión/Agasajo (informativo, sin multa)
    seed: number;
    variant: number;            // # de envíos previos este mes -> avanza la variante
}

// Etiquetas variadas para la línea de total (para que no sea siempre idéntica).
const TOTAL_LABELS = [
    (t: string) => `💰 *Total a pagar: $${t}*`,
    (t: string) => `💰 *Suma pendiente: $${t}*`,
    (t: string) => `💰 *En total serían $${t}*`,
    (t: string) => `💰 *Total pendiente: $${t}*`,
];
const TOTAL_LABELS_TODAY = [
    (t: string) => `💰 *Total a pagar hoy: $${t}*`,
    (t: string) => `💰 *Hoy corresponde: $${t}*`,
    (t: string) => `💰 *A cubrir hoy: $${t}*`,
];

const pick = <T,>(arr: T[], seed: number): T => arr[((seed % arr.length) + arr.length) % arr.length];

const renderDebtList = (items: DebtLine[]): { text: string; total: number } => {
    let text = "";
    let total = 0;
    items.forEach(item => {
        total += item.pending + item.fine;
        text += `• ${item.concept}: $${item.pending.toFixed(2)}${item.dueDateInfo}${item.fine > 0 ? ` (+ $${item.fine.toFixed(2)} multa)` : ''}\n`;
        if (item.breakdownLine) text += `${item.breakdownLine}\n`;
    });
    return { text: text.trim(), total };
};

const renderInfoList = (items: DebtLine[]): string => {
    return items.map(i => `• ${i.concept}: $${i.pending.toFixed(2)} (sin multa)`).join('\n');
};

/**
 * Construye UN solo mensaje consolidado por persona, combinando (si aplican) el recordatorio
 * de pago (con tono suave el día 1 o urgente el día 15), la multa recién generada, la multa
 * arrastrada y los valores informativos sin multa -- en vez de mandar varios WhatsApp.
 */
export function buildConsolidatedMessage(args: BuildMessageArgs): string {
    const { firstName, dayContext, paymentItems, fineFresh, fineCarried, infoItems } = args;
    const s = args.seed + args.variant;

    const blocks: string[] = [pick(GREETINGS, s).replace('{name}', firstName)];

    if (paymentItems.length > 0) {
        const { text, total } = renderDebtList(paymentItems);
        const tt = total.toFixed(2);
        // Variación estructural: a veces se omite la política o la instrucción, para que el
        // mensaje no tenga SIEMPRE el mismo esqueleto y se lea más como escrito por una persona.
        const parts: string[] = [];
        if (dayContext === 'day15') {
            parts.push(pick(PAYMENT_DAY15_INTROS, s + 1), text, pick(TOTAL_LABELS_TODAY, s)(tt));
            parts.push(pick(DAY15_MORA_WARNINGS, s + 9)); // el aviso de mora sí es clave el día 15
            if (s % 4 !== 0) parts.push(pick(POLICIES, s + 2));
        } else {
            parts.push(pick(PAYMENT_DAY1_INTROS, s + 1), text, pick(TOTAL_LABELS, s)(tt));
            if (s % 3 !== 0) parts.push(pick(POLICIES, s + 2));
            if (s % 4 !== 1) parts.push(pick(INSTRUCTIONS, s + 3));
        }
        blocks.push(parts.join('\n\n'));
    }

    if (fineFresh.length > 0) {
        const { text, total } = renderDebtList(fineFresh);
        blocks.push(`🚨 ${pick(FINE_FRESH_INTROS, s + 4)}\n\n${text}\n\n🚨 *Total con multa: $${total.toFixed(2)}*\n\n${pick(FINE_INSTRUCTIONS, s + 5)}`);
    }

    if (fineCarried.length > 0) {
        const { text, total } = renderDebtList(fineCarried);
        blocks.push(`⏳ ${pick(FINE_CARRIED_INTROS, s + 6)}\n\n${text}\n\n⏳ *Multa acumulada: $${total.toFixed(2)}*\n\n${pick(FINE_INSTRUCTIONS, s + 8)}`);
    }

    if (infoItems.length > 0) {
        blocks.push(`ℹ️ ${pick(INFO_INTROS, s + 10)}\n\n${renderInfoList(infoItems)}`);
    }

    // El cierre no siempre aparece (una persona no siempre firma cada mensaje).
    if (s % 5 !== 2) blocks.push(pick(CLOSINGS, s + 7));
    return blocks.join('\n\n').trim();
}
