// Mismo patrón que message-builder.ts (pools de frases + selección determinística por
// semilla, para que repetidos mensajes al mismo número no se lean idénticos). Estas
// plantillas todavía NO se disparan desde ningún lado -- se activan recién cuando el
// umbral de confianza (Fase 8) decida que un comprobante califica para autoaplicarse.
// Hasta entonces, el modo sombra solo registra qué respuesta habría correspondido.
//
// Regla que no se negocia: si la confianza es baja o el comprobante es sospechoso,
// la respuesta NUNCA repite un monto extraído por OCR -- podría estar mal leído, y
// confirmarle a un socio un valor incorrecto es peor que no confirmar nada.

const pick = <T,>(arr: T[], seed: number): T => arr[((seed % arr.length) + arr.length) % arr.length];

const FULL_MATCH_GREETINGS = [
    "¡Hola {name}! Recibimos tu comprobante, muchas gracias 🙌",
    "¡Gracias {name}! Ya vimos tu comprobante.",
    "Hola {name}, tu comprobante llegó perfecto, gracias 😊",
    "¡Todo listo {name}! Recibimos tu pago.",
    "Hola {name}, gracias por tu comprobante, ya quedó registrado.",
];

const FULL_MATCH_BODIES = [
    "Tus valores por ${amount} quedaron registrados correctamente. ¡Gracias por tu puntualidad! ✅",
    "Registramos ${amount} a tu favor, tu cuenta queda al día. ✅",
    "Aplicamos ${amount} a tus valores pendientes, todo en orden. ✅",
    "Confirmamos el registro de ${amount}. Quedas al día con este pago. ✅",
];

export interface FullMatchArgs {
    firstName: string;
    amount: number;
    seed: number;
}

export function buildFullMatchMessage(args: FullMatchArgs): string {
    const greeting = pick(FULL_MATCH_GREETINGS, args.seed).replace('{name}', args.firstName);
    const body = pick(FULL_MATCH_BODIES, args.seed).replace('{amount}', args.amount.toFixed(2));
    return `${greeting}\n\n${body}`;
}

const PARTIAL_MATCH_GREETINGS = [
    "¡Hola {name}! Recibimos tu comprobante, gracias 🙌",
    "Hola {name}, ya vimos tu comprobante.",
    "Gracias {name}, tu comprobante llegó bien.",
];

const PARTIAL_MATCH_BODIES = [
    "Tu comprobante cubrió ${applied} de lo pendiente. Todavía queda ${remaining} por cubrir{due}.",
    "Registramos ${applied}, gracias. Queda un saldo de ${remaining} pendiente{due}.",
    "Aplicamos ${applied} a tus valores. Te queda ${remaining} por pagar{due}.",
];

export interface PartialMatchArgs {
    firstName: string;
    applied: number;
    remaining: number;
    dueDateLabel?: string; // ej. "15 de julio" -- si no se pasa, no se menciona plazo
    seed: number;
}

export function buildPartialMatchMessage(args: PartialMatchArgs): string {
    const greeting = pick(PARTIAL_MATCH_GREETINGS, args.seed).replace('{name}', args.firstName);
    const due = args.dueDateLabel ? `, tienes plazo hasta el ${args.dueDateLabel}` : '';
    const body = pick(PARTIAL_MATCH_BODIES, args.seed)
        .replace('{applied}', args.applied.toFixed(2))
        .replace('{remaining}', args.remaining.toFixed(2))
        .replace('{due}', due);
    return `${greeting}\n\n${body}`;
}

const LOW_CONFIDENCE_GREETINGS = [
    "¡Hola {name}! Recibimos tu comprobante 🙌",
    "Hola {name}, nos llegó tu comprobante.",
    "Gracias {name}, ya vimos tu comprobante.",
];

// Deliberadamente sin ningún monto -- no se confía en lo que el OCR extrajo.
const LOW_CONFIDENCE_BODIES = [
    "No pudimos leer los valores con total seguridad, así que un administrador lo va a revisar antes de registrarlo. Te avisamos apenas quede confirmado.",
    "Todavía no pudimos confirmar los datos automáticamente, un admin lo va a revisar en breve. Gracias por tu paciencia.",
    "Vamos a pedirle a un administrador que revise tu comprobante a mano antes de registrarlo, para asegurarnos de que quede correcto.",
];

export interface LowConfidenceArgs {
    firstName: string;
    seed: number;
}

export function buildLowConfidenceMessage(args: LowConfidenceArgs): string {
    const greeting = pick(LOW_CONFIDENCE_GREETINGS, args.seed).replace('{name}', args.firstName);
    const body = pick(LOW_CONFIDENCE_BODIES, args.seed);
    return `${greeting}\n\n${body}`;
}

const DUPLICATE_SUSPECT_GREETINGS = [
    "Hola {name}, recibimos tu comprobante.",
    "¡Hola {name}! Nos llegó tu comprobante.",
];

// Tampoco menciona montos ni confirma nada -- un comprobante reusado no debe sonar a
// "ya quedó registrado" bajo ningún motivo.
const DUPLICATE_SUSPECT_BODIES = [
    "Este comprobante parece coincidir con uno que ya registramos antes, así que un administrador lo va a revisar antes de aplicarlo.",
    "Necesitamos que un administrador confirme este comprobante a mano antes de registrarlo, para evitar un posible duplicado.",
];

export interface DuplicateSuspectArgs {
    firstName: string;
    seed: number;
}

export function buildDuplicateSuspectMessage(args: DuplicateSuspectArgs): string {
    const greeting = pick(DUPLICATE_SUSPECT_GREETINGS, args.seed).replace('{name}', args.firstName);
    const body = pick(DUPLICATE_SUSPECT_BODIES, args.seed);
    return `${greeting}\n\n${body}`;
}
