import { roundMoney } from '../common/money';
// Extracción y clasificación de comprobantes de pago a partir del texto plano
// producido por OCR (tesseract.js). Puerto server-side de la lógica que hoy vive
// solo en frontend/ReceiptOCRModal.tsx, con dos correcciones encontradas al revisar
// comprobantes reales de distintos bancos:
//
// 1. Cuando el comprobante muestra "Comisión" + "Valor debitado" (ej. Banco Guayaquil),
//    el monto a aplicar al cargo es el transferido, NO el debitado (que incluye la
//    comisión). El parser original tomaba el número más grande de la imagen, lo cual
//    elegía mal en ese caso.
// 2. Las fechas vienen en al menos 4 formatos distintos según el banco/tipo de
//    comprobante (texto largo, DD/MM/YYYY con hora, YYYY/mon/DD, DD-MM-YYYY corto).

export interface ParsedReceipt {
    transactionId: string;
    amount?: number;
    date: string; // ISO yyyy-mm-dd
    originName: string;
    originAccount: string;
    destinationName: string;
    destinationAccount: string;
    bankName: string;
    rawText: string;
}

export type ReceiptType = 'app_screenshot' | 'physical_photo' | 'unknown';

export interface ReceiptClassification {
    receiptType: ReceiptType;
    confidenceScore: number; // 0..1
}

const MONTH_MAP: Record<string, string> = {
    ene: '01', jan: '01',
    feb: '02', fev: '02',
    mar: '03',
    abr: '04', apr: '04',
    may: '05', mai: '05',
    jun: '06',
    jul: '07',
    ago: '08', aug: '08',
    sep: '09', set: '09',
    oct: '10', out: '10',
    nov: '11',
    dic: '12', dec: '12',
};

const COMMISSION_KEYWORDS = ['comisión', 'comision'];
const DEBITED_KEYWORDS = ['debitado', 'debita', 'total pagado', 'total debitado'];
const PRIMARY_KEYWORDS = [
    'transferencia', 'transferido', 'transferiste', 'enviaste', 'envío', 'envio',
    'recibiste', 'recibido', 'te han transferido', 'monto', 'efectivo', 'pago',
];

function monthKeyFor(rawMonth: string): string | undefined {
    const clean = rawMonth.toLowerCase().replace(/\./g, '');
    return Object.keys(MONTH_MAP).find((k) => clean.startsWith(k));
}

// Mes abreviado leído por OCR en un recibo térmico: los dígitos que se parecen a letras se
// corrigen (0→o, 1→l) y el mes vale solo si es inequívoco: la abreviatura empieza igual y
// sus letras aparecen en orden («ot» → oct/out, ambos octubre). «ju» (junio o julio) no vale.
function ocrMonth(raw: string): string | undefined {
    if (!/[a-z]/i.test(raw)) return undefined;
    const token = raw.toLowerCase().replace(/0/g, 'o').replace(/1/g, 'l').replace(/[^a-z]/g, '');
    if (token.length < 2) return undefined;
    const exact = monthKeyFor(token);
    if (exact) return MONTH_MAP[exact];
    const isSubsequence = (needle: string, hay: string) => {
        let i = 0;
        for (const ch of hay) if (ch === needle[i]) i++;
        return i === needle.length;
    };
    const months = new Set(Object.keys(MONTH_MAP)
        .filter((key) => key[0] === token[0] && isSubsequence(token.slice(0, 3), key))
        .map((key) => MONTH_MAP[key]));
    return months.size === 1 ? [...months][0] : undefined;
}

function validIsoDate(year: string, month: string, day: string): string | null {
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function extractDate(cleanLines: string[], fullText: string): string {
    const fechaLine = cleanLines.find((l) => l.toLowerCase().includes('fecha'));
    const candidates = fechaLine ? [fechaLine, fullText] : [fullText];

    for (const source of candidates) {
        // "06 de julio de 2026" (formato largo en español, ej. app de Banco Pichincha).
        // Los espacios entre palabras son OPCIONALES a propósito: tesseract a veces los
        // pierde y lee "15 de octubrede 2026" (o "15 deoctubre de 2026"). Con `\s+`
        // obligatorio esa fecha no se reconocía y el comprobante se rechazaba con
        // "missing_receipt_date" aunque la imagen era perfectamente legible -- cinco
        // casos reales el 15-oct-2026. El mes es perezoso (`*?`) para que el "de" que
        // sigue no se lo trague el nombre del mes.
        const spanishLongDateMatch = source.match(/(\d{1,2})\s*de\s*([a-zA-Z]{3,}?)\s*de\s*(\d{4})/i);
        if (spanishLongDateMatch) {
            const key = monthKeyFor(spanishLongDateMatch[2]);
            if (key) {
                const date = validIsoDate(spanishLongDateMatch[3], MONTH_MAP[key], spanishLongDateMatch[1]);
                if (date) return date;
            }
        }

        // "16 ene 2026", "16 jan. 2026"
        const textDateMatch = source.match(/(\d{1,2})\s+([a-zA-Z]{3,})\.?\s+(\d{4})/);
        if (textDateMatch) {
            const key = monthKeyFor(textDateMatch[2]);
            if (key) {
                const date = validIsoDate(textDateMatch[3], MONTH_MAP[key], textDateMatch[1]);
                if (date) return date;
            }
        }

        // "2026/jun./13" (año primero, formato de recibos de depósito físico). El OCR de
        // esos recibos térmicos lee el mes con dígitos y signos: «2026/ju1./11»,
        // «2026/ag0./13», «2026/n0v,/12», «2026/0t ./13» (casos reales jul–nov 2026).
        const reversedDateMatch = source.match(/(\d{4})\s?[/.-]\s?([a-zA-Z0-9]{2,5})\s?[.,]?\s?[/.-]\s?(\d{1,2})\b/);
        if (reversedDateMatch) {
            const month = ocrMonth(reversedDateMatch[2]);
            if (month) {
                const date = validIsoDate(reversedDateMatch[1], month, reversedDateMatch[3]);
                if (date) return date;
            }
        }

        // "16/01/2026", "16-01-2026", "16.01.2026" (con o sin hora)
        const numDateMatch = source.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
        if (numDateMatch) {
            const date = validIsoDate(numDateMatch[3], numDateMatch[2], numDateMatch[1]);
            if (date) return date;
        }
    }

    // Nunca inventar la fecha de hoy: una fecha no reconocida requiere revisión.
    return '';
}

function roundCents(value: number): number {
    return roundMoney(value);
}

function lineContext(lines: string[], index: number): string {
    // Ventana de contexto: línea anterior + línea del match + línea siguiente, en
    // minúsculas. La etiqueta puede ir antes del monto ("Comisión" / "$0.41") o
    // después ("$40.50" / "TRANSFERENCIA A OTRAS..."), según el banco.
    const prev = index > 0 ? lines[index - 1] : '';
    const next = index < lines.length - 1 ? lines[index + 1] : '';
    return `${prev} ${lines[index]} ${next}`.toLowerCase();
}

function extractAmount(cleanLines: string[]): number | undefined {
    const amountLineRegex = /([0-9]+[.,][0-9]{2})/;

    type Candidate = { value: number; kind: 'commission' | 'debited' | 'primary' | 'other' };
    const candidates: Candidate[] = [];

    cleanLines.forEach((line, idx) => {
        const match = line.match(amountLineRegex);
        if (!match) return;
        const value = parseFloat(match[1].replace(',', '.'));
        if (value <= 0.01) return;

        const context = lineContext(cleanLines, idx);
        let kind: Candidate['kind'] = 'other';
        if (COMMISSION_KEYWORDS.some((k) => context.includes(k))) kind = 'commission';
        else if (DEBITED_KEYWORDS.some((k) => context.includes(k))) kind = 'debited';
        else if (PRIMARY_KEYWORDS.some((k) => context.includes(k))) kind = 'primary';

        candidates.push({ value, kind });
    });

    if (candidates.length === 0) return undefined;

    const primary = candidates.filter((c) => c.kind === 'primary');
    if (primary.length > 0) return Math.max(...primary.map((c) => c.value));

    // Sin candidato "primary" explícito: si hay debitado + comisión, restar la comisión.
    const debited = candidates.filter((c) => c.kind === 'debited');
    const commission = candidates.filter((c) => c.kind === 'commission');
    if (debited.length > 0 && commission.length > 0) {
        return roundCents(Math.max(...debited.map((c) => c.value)) - Math.max(...commission.map((c) => c.value)));
    }

    const other = candidates.filter((c) => c.kind === 'other');
    if (other.length > 0) return Math.max(...other.map((c) => c.value));

    return Math.max(...candidates.map((c) => c.value));
}

const KNOWN_BANK_MARKERS = ['pichincha', 'guayaquil', 'produbanco', 'pacífico', 'pacifico', 'internacional', 'banco'];

// 1 a 4 palabras con inicial mayúscula y sin dígitos ("Ponce Mendoza Johanna Elizabeth",
// "Andrade Velez Nixon Josue") — forma común a un nombre de persona en estos comprobantes.
// Se usa tanto para el fallback de "líneas de nombre sueltas" (Guayaquil) como para
// validar que lo que sigue a "De "/"A " realmente sea un nombre y no una frase.
const NAME_WORDS = /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){0,3}$/;
const BARE_NAME_LINE = /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){1,3}$/;
// Pichincha recorta el último nombre en pantalla ("A Andrade Velez Nixon J...").
// Conservar esa abreviatura explícita permite contrastarla después con el titular
// configurado; nunca se completa aquí un nombre que no figure en el comprobante.
const PICHINCHA_TRUNCATED_RECIPIENT = /^((?:[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{1,}\s+){3,}[A-ZÁÉÍÓÚÑ][a-záéíóúñ]*)(?:\.{2,}|…)$/;

export function editDistance(a: string, b: string): number {
    const row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        let diagonal = row[0];
        row[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const above = row[j];
            row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
            diagonal = above;
        }
    }
    return row[b.length];
}

export function parseReceiptText(text: string): ParsedReceipt {
    const cleanLines = text.split('\n').map((l) => l.trim()).filter((l) => l);
    const lowerText = text.toLowerCase();

    const extractedAmount = extractAmount(cleanLines);
    const extractedDate = extractDate(cleanLines, text);

    let originName = '';
    let destinationName = '';
    if (lowerText.includes('pichincha')) {
        const recipientLine = cleanLines.find((line) => /^a\s+/i.test(line));
        const printedName = recipientLine?.replace(/^a\s+/i, '').trim() || '';
        if (PICHINCHA_TRUNCATED_RECIPIENT.test(printedName)) destinationName = printedName;
    }
    let originAccount = '';
    let destinationAccount = '';
    let currentContext: 'origin' | 'destination' | 'unknown' = 'unknown';

    for (let i = 0; i < cleanLines.length; i++) {
        const line = cleanLines[i].toLowerCase();

        if (line.includes('origen') || line.includes('debita')) currentContext = 'origin';
        if (line.includes('destino') || line.includes('beneficia') || line.includes('acredita')) currentContext = 'destination';

        if (line.includes('nombre')) {
            const namePart = cleanLines[i].split(/nombre[:\s]*/i)[1] || '';
            const nameVal = namePart.trim() || (cleanLines[i + 1] && !cleanLines[i + 1].includes(':') ? cleanLines[i + 1] : '');

            if (nameVal) {
                if (currentContext === 'origin' && !originName) originName = nameVal;
                else if (currentContext === 'destination' && !destinationName) destinationName = nameVal;
                else if (currentContext === 'unknown') {
                    if (!originName) originName = nameVal;
                    else if (!destinationName) destinationName = nameVal;
                }
            }
        }

        // Formato "A <nombre>" / "De <nombre>" (ej. app de Banco Pichincha). Exige que lo
        // que sigue "parezca" un nombre (palabras con mayúscula inicial, sin dígitos) —
        // si no, es una frase ("de ahorros... perteneciente a", "del Pacífico") y hay que
        // dejar el campo vacío en vez de guardar basura con apariencia de dato válido.
        const deMatch = cleanLines[i].match(/^de\s+(.+)$/i);
        if (deMatch && !originName && NAME_WORDS.test(deMatch[1].trim())) {
            originName = deMatch[1].trim();
        }
        const aMatch = cleanLines[i].match(/^a\s+(.+)$/i);
        if (aMatch && !destinationName && NAME_WORDS.test(aMatch[1].trim())) {
            destinationName = aMatch[1].trim();
        }

        if (line.includes('cuenta') || (line.includes('mero') && !line.includes('correo'))) {
            const accRegex = /(\d[\d.\s-]+\d|[*xX•][*xX•\s-]*\d{4,}|\d+[-]\d+)/;
            const accMatch = cleanLines[i].match(accRegex);
            let accVal = accMatch ? accMatch[0].replace(/\s/g, '') : '';
            if (!accVal && cleanLines[i + 1]) {
                const nextMatch = cleanLines[i + 1].match(accRegex);
                if (nextMatch) accVal = nextMatch[0].replace(/\s/g, '');
            }

            if (accVal) {
                if (currentContext === 'origin' && !originAccount) originAccount = accVal;
                else if (currentContext === 'destination' && !destinationAccount) destinationAccount = accVal;
            }
        }
    }

    // Pichincha's pale destination label/mask is sometimes read as "Cuerracestiro 7 0824",
    // "Cierra cestira 2 0824" (caso real, 04-nov-2026) or "Cuertacestira 0824" (caso real,
    // 14-dic-2026: «Cuenta» leída como «Cuerta»). Keep only the four printed digits from that
    // known destination field. Verification of the holder and configured full account
    // belongs to AutoApplyService.
    if (!destinationAccount && /pichincha/i.test(text)) {
        const destinationLine = cleanLines.find(line => /^(?:cu[a-z]{1,4}a|cierr?a)\s*(?:cestir[ao]|cestino|destino|destira)\b/i.test(line));
        const suffix = destinationLine?.match(/(?:^|[^\d])(\d{4})\s*$/);
        if (suffix) destinationAccount = suffix[1];
    }
    // Si ni así: la línea de la cuenta destino es la que precede a «Banco destino <banco>»,
    // que el OCR lee como «Barco cestira Banco Pichincha» y nunca empieza por «Banco».
    // La etiqueta llega de mil formas («Crrrracestiroa», «Cierta cestiro», «Cteria»,
    // «CtePIAa Cstipo»: 16 comprobantes reales jul–dic 2026), y a veces el «***» de la
    // máscara se pega a los cuatro dígitos como un 2 o un 7 («20824»). Solo se toman
    // esos cuatro dígitos; el titular y la cuenta completa los verifica AutoApplyService.
    if (!destinationAccount && /pichincha/i.test(text)) {
        const bankLineIdx = cleanLines.findIndex((line, idx) => idx > 0 && /^\S+\s+\S+\s+banco\b/i.test(line) && !/^banco\b/i.test(line));
        const accountLine = bankLineIdx > 0 ? cleanLines[bankLineIdx - 1] : '';
        const suffix = /^[a-z]/i.test(accountLine) ? accountLine.match(/(?:^|[\s:|])[27]?(\d{4})\s*$/) : null;
        if (suffix) destinationAccount = suffix[1];
    }

    // Fallback: bancos que listan nombres de origen/destino sin ninguna etiqueta
    // (ej. app de Banco Guayaquil) — toma las primeras dos líneas que parecen "nombre
    // de persona" y no coinciden con ningún marcador bancario conocido.
    if (!originName && !destinationName) {
        const bareNameLines = cleanLines.filter(
            (l) => BARE_NAME_LINE.test(l) && !KNOWN_BANK_MARKERS.some((m) => l.toLowerCase().includes(m)),
        );
        if (bareNameLines.length >= 1) originName = bareNameLines[0];
        if (bareNameLines.length >= 2) destinationName = bareNameLines[1];
    }

    // Bug real (encontrado corriendo los tests, no al trazarlos a mano): en una
    // transferencia entre bancos distintos, el texto menciona tanto el banco emisor
    // (el que generó el comprobante, ej. "Banco Guayaquil" en el encabezado) como el
    // banco destino (ej. "Banco Pichincha" en la cuenta de destino). Un orden de
    // prioridad fijo por nombre de banco elegía mal apenas el banco destino coincidía
    // con uno de mayor prioridad. Ahora se toma el que aparece primero en el texto,
    // porque el logo/encabezado de la app siempre precede a la mención del destino.
    const BANK_MARKERS: Array<[string[], string]> = [
        [['pichincha'], 'Banco Pichincha'],
        [['guayaquil'], 'Banco Guayaquil'],
        [['produbanco'], 'Produbanco'],
        [['pacifico', 'pacífico'], 'Banco del Pacífico'],
        [['internacional'], 'Banco Internacional'],
    ];
    let bankName = '';
    let bankNameIndex = Infinity;
    for (const [keywords, label] of BANK_MARKERS) {
        for (const keyword of keywords) {
            const idx = lowerText.indexOf(keyword);
            if (idx !== -1 && idx < bankNameIndex) {
                bankNameIndex = idx;
                bankName = label;
            }
        }
    }
    // «BANCO PICMINCIA», «BANCO ESCMINCHA», «BancoPichincaa» (fotos reales de pantalla y de
    // recibos térmicos): la palabra que sigue a «banco» a 3 letras o menos de «pichincha».
    if (!bankName) {
        for (const match of lowerText.matchAll(/banco\s*([a-z]{7,11})/g)) {
            if (editDistance(match[1], 'pichincha') <= 3) { bankName = 'Banco Pichincha'; break; }
        }
    }

    // Los recibos físicos reales imprimen «Documento. - 123456» o incluso
    // «Documento. * 123456». El OCR conserva el número pero intercala esos
    // signos; exigir la etiqueta evita tomar un número de cuenta por referencia.
    // La barra vertical es el borde de la tarjeta de Pichincha leído como "|" (caso real:
    // "N. de comprobante | 73617841").
    // «pocumento» es la D del recibo térmico leída como P (caso real, 13-oct-2026).
    const txRegex = /(?:[dp]ocumento|comprobante|transacci[oó]n|referencia|no\.)[ \t.:*#|-]*(?:\r?\n[ \t]*)?(\d{5,})/i;
    let txMatch = text.match(txRegex);
    if (!txMatch) {
        // Bancos como Pichincha imprimen "N° de comprobante <dígitos>", pero tesseract
        // suele corromper la palabra "comprobante" en variantes reales observadas como
        // "comprobarie", "comprobarte", "comprabarie" -- el prefijo "compr" sobrevive
        // en esos casos, así que se usa como respaldo (exigiendo 5+ dígitos para no
        // matchear ruido de otra línea, ej. un número de cuenta corto).
        const fuzzyTxRegex = /compr\w*[:\s|]+(\d{5,})/i;
        txMatch = text.match(fuzzyTxRegex);
    }
    if (!txMatch) {
        // Último recurso: a veces tesseract corrompe tanto la palabra que ni el
        // prefijo "compr" sobrevive (caso real: "N cocamprobarte 74527382"). En los
        // comprobantes de Pichincha esa línea suele ser la anterior a "Verificar la
        // transacción con este QR", que tesseract sí lee de forma consistente -- se
        // usa esa frase como ancla posicional en vez de seguir adivinando variantes
        // de la misma palabra corrompida. No siempre es la línea INMEDIATA anterior:
        // algunos comprobantes traen una línea "Motivo: Transferencia" de por medio
        // (leída como "Mativa Transferencia" u otra corrupción sin dígitos) -- caso
        // real donde `lines[verifyIdx - 1]` apuntaba a esa línea intermedia y no al
        // número, dejando el comprobante sin transactionId aunque el dígito estuviera
        // ahí mismo. Se buscan las últimas 3 líneas antes del ancla, de más cercana a
        // más lejana, y se toma la primera con 5+ dígitos.
        const lines = text.split('\n');
        // "Verificala transacción" (sin la r) también es real.
        const verifyIdx = lines.findIndex((line) => /verificar?\s*la transacci[oó]n/i.test(line));
        if (verifyIdx > 0) {
            for (let i = verifyIdx - 1; i >= Math.max(0, verifyIdx - 3); i--) {
                const lineMatch = lines[i].match(/(\d{5,})/);
                if (lineMatch) { txMatch = lineMatch; break; }
            }
        }
    }
    const transactionId = txMatch ? txMatch[1] : '';

    return {
        transactionId,
        amount: extractedAmount,
        date: extractedDate,
        originName,
        originAccount,
        destinationName,
        destinationAccount,
        bankName,
        rawText: cleanLines.join('\n'),
    };
}

const APP_SCREENSHOT_MARKERS = [
    'transferencia exitosa', 'transferencia a otras', 'te han transferido', 'verificar la transacción',
    'envío realizado', 'ha enviado',
];
const PHYSICAL_PHOTO_MARKERS = ['cnb', 'ruc cnb', 'control', 'documento', 'guarde su recibo', 'cuidar', 'cuenta de ahorros'];

export function classifyReceipt(text: string, parsed: ParsedReceipt): ReceiptClassification {
    const lowerText = text.toLowerCase();

    const appMarkerHits = APP_SCREENSHOT_MARKERS.filter((m) => lowerText.includes(m)).length;
    const physicalMarkerHits = PHYSICAL_PHOTO_MARKERS.filter((m) => lowerText.includes(m)).length;

    let receiptType: ReceiptType = 'unknown';
    if (appMarkerHits > physicalMarkerHits && appMarkerHits > 0) receiptType = 'app_screenshot';
    else if (physicalMarkerHits > 0) receiptType = 'physical_photo';

    // Monto y nombre pesan más que banco/N° de comprobante: son los campos que
    // realmente importan para aplicar el pago y para cruzar contra el teléfono de
    // WhatsApp — un comprobante sin nombre no debería calificar como alta confianza
    // solo porque el banco y el N° de comprobante sí se identificaron.
    const weightedFields: Array<[boolean, number]> = [
        [parsed.amount !== undefined, 2],
        [!!parsed.date, 1],
        [!!(parsed.originName || parsed.destinationName), 2],
        [!!parsed.bankName, 0.5],
        [!!parsed.transactionId, 0.5],
    ];
    const totalWeight = weightedFields.reduce((sum, [, w]) => sum + w, 0);
    const fieldScore = weightedFields.reduce((sum, [present, w]) => sum + (present ? w : 0), 0) / totalWeight;

    // Las capturas de apps siguen un layout predecible por banco: si se identificó el
    // banco y el tipo de comprobante, la extracción es más confiable que una foto física
    // (más variable en ángulo/luz/ruido de OCR), aun con los mismos campos presentes.
    const typeConfidence = receiptType === 'app_screenshot' ? 1 : receiptType === 'physical_photo' ? 0.7 : 0.4;

    const confidenceScore = Math.round(fieldScore * typeConfidence * 10000) / 10000;

    return { receiptType, confidenceScore };
}

/** An OCR amount/date alone does not establish that an image is a payment receipt. */
export function isUnverifiedDocument(text: string, parsed: ParsedReceipt, classification: ReceiptClassification): boolean {
    return classification.receiptType === 'unknown'
        && classification.confidenceScore <= 0.2
        && !parsed.bankName
        && !parsed.transactionId
        && !/banco|cooperativa|dep[oó]sito|transferencia|transacci[oó]n|comprobante|documento/i.test(text);
}
