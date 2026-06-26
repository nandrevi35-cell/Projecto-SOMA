// Mismo "matrix" de frases que NotificationsPanel.tsx (frontend), portado al backend para que
// el cron de envío automático genere mensajes con la misma variedad que el envío manual.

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
];

const INTROS = [
    "Te recordamos tus valores pendientes acumulados a la fecha:",
    "Queríamos recordarte que tienes los siguientes valores pendientes por cancelar:",
    "Te compartimos el detalle de tus aportes y pagos que aún se encuentran pendientes:",
    "Por favor, revisa tus valores pendientes para estar al día con el grupo:",
    "Te enviamos el recordatorio de tus pagos acumulados por realizar:",
];

const POLICIES = [
    "*Aviso:* Los Aportes y Préstamos son de cumplimiento obligatorio hasta la fecha máxima designada. Otros rubros no generan multas.",
    "*Recordatorio:* La fecha límite es obligatoria para Aportes y Préstamos. Los demás valores no aplican recargos.",
    "*Nota:* Solo los Aportes y Préstamos tienen fecha tope obligatoria. Gestión o Agasajo no generan mora.",
];

const INSTRUCTIONS = [
    "Por favor, recuerda realizar tu pago y reportarlo a la administración.",
    "Agradecemos tu compromiso. Estaremos atentos a tu aviso de pago.",
    "No olvides reportar tu transferencia o pago en efectivo a los encargados.",
];

const FINE_INTROS = [
    "te informamos que se aplicó una multa por mora sobre los siguientes valores:",
    "queremos avisarte que tienes valores con multa por atraso en el pago:",
    "se generó un recargo por mora en tu cuenta, te detallamos los valores:",
];

const FINE_INSTRUCTIONS = [
    "Te recomendamos regularizar a la brevedad para evitar que la multa siga incrementando.",
    "Mientras más pronto se regularice, menor será el recargo acumulado. Quedamos atentos.",
    "Por favor acércate con la administración para coordinar el pago y evitar más recargos.",
];

const CLOSINGS = [
    "¡Muchas gracias! 🙌",
    "¡Saludos! 🤝",
    "¡Muchas gracias por tu apoyo! ✨",
    "SOMA.",
    "Cordialmente.",
];

export interface DebtLine {
    concept: string;
    pending: number;
    fine: number;
    dueDateInfo: string;
    breakdownLine?: string;
}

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

/**
 * Construye UN solo mensaje consolidado por persona, combinando (si aplican) el bloque de
 * recordatorio de pago y el bloque de aviso de multa -- en vez de mandar un WhatsApp separado
 * por cada regla que coincide el mismo día.
 */
export function buildConsolidatedMessage(
    firstName: string,
    paymentItems: DebtLine[],
    fineItems: DebtLine[],
    seed: number,
): string {
    const greeting = pick(GREETINGS, seed).replace('{name}', firstName);
    const closing = pick(CLOSINGS, seed + 7);

    const blocks: string[] = [greeting];

    if (paymentItems.length > 0) {
        const { text, total } = renderDebtList(paymentItems);
        const intro = pick(INTROS, seed + 1);
        const policy = pick(POLICIES, seed + 2);
        const instruction = pick(INSTRUCTIONS, seed + 3);
        blocks.push(`${intro}\n\n${text}\n\n💰 *Total a pagar: $${total.toFixed(2)}*\n\n${policy}\n\n${instruction}`);
    }

    if (fineItems.length > 0) {
        const { text, total } = renderDebtList(fineItems);
        const fineIntro = pick(FINE_INTROS, seed + 4);
        const fineInstruction = pick(FINE_INSTRUCTIONS, seed + 5);
        blocks.push(`🚨 Además, ${fineIntro}\n\n${text}\n\n🚨 *Total con multa: $${total.toFixed(2)}*\n\n${fineInstruction}`);
    }

    blocks.push(closing);
    return blocks.join('\n\n').trim();
}
