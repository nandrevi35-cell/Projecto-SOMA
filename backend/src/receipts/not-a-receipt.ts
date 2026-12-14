import type { ParsedReceipt } from '../charges/receipt-parser';

/**
 * ¿La imagen que llegó al número de comprobantes es, con certeza, algo que NO es un pago?
 * (docs/comprobantes-que-no-son-pago.md)
 *
 * Caso real (7 dic 2026): una socia nueva mandó dos capturas de la propia app de SOMA (la
 * pantalla de inicio de sesión con un error y su panel, preguntando si debía instalar la app).
 * Entraron como comprobantes, quedaron en Revisar Pagos y a los 3 días saltó la alerta de
 * «Comprobantes sin resolver». Antes, la administración ya había descartado a mano capturas
 * de la tabla del reparto de interés enviadas por error.
 *
 * Solo se descarta con evidencia POSITIVA de que es otra cosa (textos de pantallas de SOMA) y
 * ninguna señal de pago (banco, N.º de transacción o palabras de comprobante bancario). Una
 * imagen simplemente ilegible NO se descarta: puede ser un pago real mal fotografiado y sigue
 * yendo a revisión, como siempre.
 */
export interface NotAReceiptVerdict {
    code: 'soma_app_screen';
    /** Motivo que queda en `dismissed_reason` y se ve en Revisar Pagos. */
    reason: string;
    /** Textos de SOMA que se reconocieron (auditoría). */
    markers: string[];
}

/** Minúsculas, sin tildes y con los saltos de línea como espacios (el OCR corta frases). */
export function normalizeOcr(text: string): string {
    return text
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ');
}

/** Frases de pantallas de SOMA que ningún comprobante bancario trae. */
const SOMA_SCREEN_MARKERS: Array<[string, RegExp]> = [
    ['bancasoma', /bancasoma/],
    ['ingresa tus credenciales', /ingresa tus credenciales/],
    ['usuario o cédula', /usuario o cedula/],
    ['olvidaste tu contraseña', /olvidaste tu contrasena/],
    ['iniciar sesión', /iniciar sesion/],
    ['debes verificar tu número', /debes verificar tu numero/],
    ['mis grupos', /mis grupos/],
    ['entrar al grupo', /entrar al grupo/],
    ['instala soma', /instala soma/],
    ['estás en N grupo', /estas en \d+ grupos?/],
    ['lo que debes', /lo que debes/],
    ['lo que ahorraste', /lo que ahorraste/],
    ['cómo pagar', /como pagar/],
    ['mi capital trabajando', /mi capital trabajando/],
    ['camino al 65', /camino al 65/],
    // Tabla del reparto de interés del panel de administración (el OCR la deja muy rota:
    // «cumPLEss%», «GUMPLL», «zQuITATIVA»).
    ['equitativa', /quitativ/],
];

/** Señales de que SÍ puede ser un comprobante bancario: con cualquiera, nunca se descarta solo. */
const PAYMENT_WORDS = /transferencia|deposito|beneficiari|efectivo|cuenta (de )?(origen|destino|ahorros|corriente)|(n|no|num|numero)[.º°o]* ?(de )?comprobante|referencia|monto (transferido|enviado|debitado)|pago exitoso|enviaste|te transfirio|has recibido/;

export function detectNotAReceipt(text: string, parsed: Partial<Pick<ParsedReceipt, 'bankName' | 'transactionId'>>): NotAReceiptVerdict | null {
    if (parsed.bankName || parsed.transactionId) return null;
    const normalized = normalizeOcr(text);
    if (PAYMENT_WORDS.test(normalized)) return null;

    const markers = SOMA_SCREEN_MARKERS.filter(([, pattern]) => pattern.test(normalized)).map(([label]) => label);
    // La tabla del reparto repite «cumple N %» en cada fila (el OCR a veces lee «GUMPLL»): tres
    // veces o más bastan, porque ningún comprobante lo dice ni una vez.
    const interestTable = (normalized.match(/[cg][uo]mpl/g) || []).length >= 3;
    if (interestTable) markers.push('cumple (tabla del reparto)');

    // Si no, dos frases distintas: una sola coincidencia podría ser casualidad del OCR.
    if (!interestTable && markers.length < 2) return null;
    return {
        code: 'soma_app_screen',
        reason: 'No es un comprobante: captura de una pantalla de SOMA (descartado automáticamente)',
        markers,
    };
}
