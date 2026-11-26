// ¿El socio dijo que este comprobante es ahorro extra? (docs/ahorro-extra.md §4.4, fase 2)
// Puro: recibe el texto que acompaña al comprobante (pie de foto + mensajes cercanos, ver
// getContextText) y decide. Solo un pedido EXPLÍCITO cuenta; si además nombra otro concepto
// ("la cuota y el resto ahorro extra") es mixto y va siempre a revisión.

export type ExtraSavingsIntent = 'none' | 'extra_savings' | 'mixed';

const normalize = (text: string): string =>
    text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');

// Formas en que un socio dice "esto es ahorro extra".
const EXTRA_PATTERNS = [
    /\bahorro\s+extra\b/,
    /\bahorro\s+adicional\b/,
    /\bextra\s+de\s+ahorro\b/,
    /\bdeposito\s+(de\s+)?(ahorro\s+)?extra\b/,
    /\bpara\s+(mi\s+)?ahorro\s+extra\b/,
    /\bahorrar\s+extra\b/,
];

// Otros conceptos que, junto al ahorro extra, vuelven el mensaje mixto.
const OTHER_CONCEPTS = [
    /\bcuotas?\b/, /\baportes?\b/, /\bmensualidad(es)?\b/, /\bprestamos?\b/, /\bcapital\b/,
    /\binteres(es)?\b/, /\bmultas?\b/, /\bmoras?\b/, /\bagasajos?\b/, /\bgestion\b/,
    /\bactividad(es)?\b/, /\bel\s+resto\b/, /\by\s+lo\s+demas\b/, /\bdeuda\b/,
];

export function detectExtraSavingsIntent(text: string | null | undefined): ExtraSavingsIntent {
    const value = normalize(String(text ?? ''));
    if (!value.trim()) return 'none';
    if (!EXTRA_PATTERNS.some((pattern) => pattern.test(value))) return 'none';
    // "ahorro extra" ya contiene "ahorro": se quita la frase antes de buscar otros conceptos.
    const rest = EXTRA_PATTERNS.reduce((acc, pattern) => acc.replace(new RegExp(pattern.source, 'g'), ' '), value);
    return OTHER_CONCEPTS.some((pattern) => pattern.test(rest)) ? 'mixed' : 'extra_savings';
}
