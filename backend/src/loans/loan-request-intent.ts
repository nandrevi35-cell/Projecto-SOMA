/**
 * ¿Un mensaje de WhatsApp es alguien pidiendo un préstamo? (docs/solicitudes-de-prestamo.md
 * → «Pedidos por WhatsApp»). Los préstamos se piden desde SOMA; a quien lo pide por mensaje
 * se le responde con el enlace y el video que muestra cómo hacerlo.
 *
 * Tiene que separar «quiero un préstamo» de «el pago de mi préstamo»: los socios escriben
 * mucho sobre préstamos al mandar comprobantes, y responderles con instrucciones para pedir
 * uno sería ruido. Por eso exige una intención de PEDIR y descarta los mensajes que hablan de
 * pagar, cuotas o comprobantes. Pura y sin acentos, para probarla con frases reales.
 */

const normalize = (text: string): string =>
    text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9ñ\s?¿]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

// Palabras de préstamo: «préstamo», «prestamito», «prestado», «prestar», «préstenme»…
const LOAN_WORD = /\bprest(amo|amito|amos|ado|ada|ar|eme|enme|en|an|e|a|ame|arme|arnos)\b/;

// Intención de pedir: un verbo de pedido junto a la palabra préstamo, o el verbo «prestar»
// dirigido a SOMA («me prestan», «me pueden prestar», «préstenme»).
const ASK_FOR_LOAN = [
    /\b(quiero|quisiera|queria|necesito|necesitaria|ocupo|ocuparia|deseo|desearia|solicito|solicitar|solicitarles|pedir|pido|pedirles|sacar|saco|hacer|hago|tramitar|acceder a|aplicar a|podria tener|puedo tener)\b[\w\s]{0,30}\bprest(amo|amito)\b/,
    /\bme (pueden|podrian|puede|podria|podran|presta|prestan|prestarian|prestaria|haran|hacen|dan|darian)\b[\w\s]{0,20}\bprest(ar|amo|amito|ado)\b/,
    /\b(me prestan|me presta|me prestarian|me prestaria|prestenme|prestame|prestarme)\b/,
    /\b(como|donde|cuando|puedo|se puede|hay como|habra)\b[\w\s]{0,20}\b(pedir|solicitar|sacar|hacer|tramitar)\b[\w\s]{0,15}\bprest(amo|amito)\b/,
    /\b(hay|tienen|dan|dais|habra|hacen)\b[\w\s]{0,10}\bprest(amos|amo)\b[\w\s]{0,15}\?/,
    /\bun prest(amo|amito)\b[\w\s]{0,15}\bpor favor\b/,
    /^(prestamo|prestamito)\s*\??$/,
];

// Hablan de algo que ya existe: pagar, cuotas, abonos, comprobantes, transferencias.
const ABOUT_EXISTING_LOAN = /\b(pag(o|ue|ar|ando|ado|ada|amos|ue|ues|aste|o)|cancel(ar|o|e|ado)|cuota|cuotas|abon(o|ar|e|ando)|comprobante|transferencia|transferi|deposit(o|e|ar)|deuda|debo|saldo|interes(es)?|multa|mora|recibo|capital)\b/;

export function isLoanRequestMessage(text: string | null | undefined): boolean {
    const clean = normalize(String(text ?? ''));
    if (!clean || clean.length > 400 || !LOAN_WORD.test(clean)) return false;
    if (ABOUT_EXISTING_LOAN.test(clean)) return false;
    return ASK_FOR_LOAN.some((pattern) => pattern.test(clean));
}
