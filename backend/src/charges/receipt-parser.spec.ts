import { classifyReceipt, parseReceiptText } from './receipt-parser';

// Fixtures basados en la estructura de comprobantes reales recibidos por el grupo
// (nombres y montos representativos; cuentas/números de comprobante inventados a
// propósito para no dejar identificadores financieros reales en el repo).

const PICHINCHA_APP = `
BANCO PICHINCHA
¡Transferencia exitosa!
$ 20,50
A Andrade Velez Nixon Josue
El 06 de julio de 2026
De Andrade Leones Jenny Maribel
Cuenta destino
*** *** 0824
Banco destino
Banco Pichincha
Cuenta origen
1111 22 3333
N. de comprobante
40000001
Verificar la transacción con este QR.
`;

const PHYSICAL_DEPOSIT = `
BANCO PICHINCHA C.A.
DEPOSITO
CUENTA DE AHORROS
Nombre CNB: COPITIENDA EXPRESS
RUC CNB...: 1799999999001
Cuenta...: 22XXXXXX24
Nombre...: ANDRADE VELEZ NIXON JOSUE
Efectivo.: 119.50
Moneda...: USD
Documento: 040001
Fecha....: 2026/jun./13 12:38
Control..: 40000002
**GUARDE SU RECIBO**
*Cuidar la clave es su responsabilidad
Client
`;

const GUAYAQUIL_APP = `
Banco Guayaquil
No.0000040003
$40.50
TRANSFERENCIA A OTRAS INSTITUCIONES FINANCIERAS
15/02/2026 16:26:31
Tu transferencia llegará de forma inmediata
Ponce Mendoza Johanna Elizabeth
Ahorros - 002XXX3135
Andrade Velez Nixon Josue
Banco Pichincha Ahorros - 220XXX0824
Comisión
$0.41
Valor debitado
$40.91
`;

// Formato "frase corrida" (Banco del Pacífico) — no contemplado al diseñar el parser,
// usado para probar qué pasa con un banco/layout nunca visto.
const PACIFICO_APP = `
Envío realizado
Maria Riasco ha enviado $4.00 a la cuenta
de ahorros 105...8132 perteneciente a
Nuñez Caisapanta Maria Belen de Banco
del Pacífico
Sábado, 13 jun 2026 - 10:10
Número de comprobante: 7622937
`;

const PRODUBANCO_APP = `
Produbanco
Transferencia exitosa
Te han transferido $20,00 a tu cuenta XXX824 de BANCO PICHINCHA
Motivo:
Pago
Fecha:
07-09-2025
Referencia:
40000004
¡Únete al plan be!
`;

describe('parseReceiptText', () => {
    it('reconoce el documento con separadores variables en depósitos físicos', () => {
        for (const separator of ['. - ', '. * ', '. : ']) {
            const parsed = parseReceiptText(`Depósito\nEfectivo: 137.67\nDocumento${separator}40000991\nFecha: 13/08/2026`);
            expect(parsed.transactionId).toBe('40000991');
        }
    });

    it('no confunde una referencia corta con un número de transacción', () => {
        const parsed = parseReceiptText('Transferencia exitosa\nReferencia: 824\nMonto $20.00');
        expect(parsed.transactionId).toBe('');
    });

    it('no inventa una fecha si no se reconoce o si es imposible', () => {
        expect(parseReceiptText('Transferencia exitosa\nMonto $20.00\nReferencia 12345').date).toBe('');
        expect(parseReceiptText('Transferencia exitosa\nMonto $20.00\nFecha 31/02/2026').date).toBe('');
    });
    it('reconoce la fecha larga aunque el OCR pegue o pierda los espacios (caso real, 15-oct-2026)', () => {
        // Cinco comprobantes reales leídos como "octubrede": el OCR perdió el espacio
        // antes del segundo "de" y la fecha se daba por no detectada.
        const conFecha = (linea: string) => `Transferencia exitosa\nMonto $20.00\nA Fulano Perez\n${linea}\nN. de comprobante\n40000001`;
        expect(parseReceiptText(conFecha('El 15 de octubrede 2026')).date).toBe('2026-10-15');
        expect(parseReceiptText(conFecha('El 15 deoctubre de 2026')).date).toBe('2026-10-15');
        expect(parseReceiptText(conFecha('El 15 de octubre de 2026')).date).toBe('2026-10-15');
        expect(parseReceiptText(conFecha('El 06 de julio de 2026')).date).toBe('2026-07-06');
        expect(parseReceiptText(conFecha('El 3 de diciembrede 2026')).date).toBe('2026-12-03');
    });

    it('la tolerancia de espacios no inventa fechas: mes desconocido o fecha imposible siguen vacíos', () => {
        const conFecha = (linea: string) => `Transferencia exitosa\nMonto $20.00\n${linea}`;
        expect(parseReceiptText(conFecha('El 15 de xyzabcde 2026')).date).toBe('');
        expect(parseReceiptText(conFecha('El 31 de febrerode 2026')).date).toBe('');
    });

    it('extrae monto, fecha, banco y nombres de una app (Pichincha) con formato "A/De <nombre>"', () => {
        const parsed = parseReceiptText(PICHINCHA_APP);

        expect(parsed.amount).toBe(20.5);
        expect(parsed.date).toBe('2026-07-06');
        expect(parsed.bankName).toBe('Banco Pichincha');
        expect(parsed.transactionId).toBe('40000001');
        expect(parsed.destinationName).toBe('Andrade Velez Nixon Josue');
        expect(parsed.originName).toBe('Andrade Leones Jenny Maribel');
    });

    it('extrae el monto de un depósito físico (formato recibo POS) usando la etiqueta "Efectivo"', () => {
        const parsed = parseReceiptText(PHYSICAL_DEPOSIT);

        expect(parsed.amount).toBe(119.5);
        expect(parsed.date).toBe('2026-06-13');
        expect(parsed.transactionId).toBe('040001');
    });

    it('usa el monto transferido, no el valor debitado, cuando hay comisión (Banco Guayaquil)', () => {
        const parsed = parseReceiptText(GUAYAQUIL_APP);

        // Bug real encontrado en el parser original (frontend): tomaba el número más
        // grande de la imagen (40.91, el debitado con comisión incluida) en vez del
        // monto realmente transferido (40.50).
        expect(parsed.amount).toBe(40.5);
        expect(parsed.date).toBe('2026-02-15');
        expect(parsed.bankName).toBe('Banco Guayaquil');
    });

    it('extrae nombres de origen/destino sin ninguna etiqueta cercana (líneas sueltas de Guayaquil)', () => {
        const parsed = parseReceiptText(GUAYAQUIL_APP);

        expect(parsed.originName).toBe('Ponce Mendoza Johanna Elizabeth');
        expect(parsed.destinationName).toBe('Andrade Velez Nixon Josue');
    });

    it('parsea un comprobante sin nombre de remitente (notificación del banco receptor)', () => {
        const parsed = parseReceiptText(PRODUBANCO_APP);

        expect(parsed.amount).toBe(20);
        expect(parsed.date).toBe('2025-09-07');
        expect(parsed.bankName).toBe('Produbanco');
        // Ningún nombre extraíble — el matching debe apoyarse en el teléfono de WhatsApp.
        expect(parsed.originName).toBe('');
    });

    it('no inventa un nombre incorrecto en un banco/formato no contemplado (frase corrida, Banco del Pacífico)', () => {
        const parsed = parseReceiptText(PACIFICO_APP);

        // Monto, fecha, banco y N° de comprobante se extraen bien con heurísticas
        // genéricas incluso en un formato nunca visto.
        expect(parsed.amount).toBe(4);
        expect(parsed.date).toBe('2026-06-13');
        expect(parsed.bankName).toBe('Banco del Pacífico');
        expect(parsed.transactionId).toBe('7622937');

        // Bug real encontrado: la línea "de ahorros 105...8132 perteneciente a" empieza
        // con "de " (la misma pista usada para el formato "De <nombre>" de Pichincha), y
        // el parser original habría tomado el resto de la línea como si fuera un nombre.
        // Es preferible dejar el campo vacío a guardar basura con apariencia de dato real.
        expect(parsed.originName).toBe('');
        expect(parsed.destinationName).toBe('');
    });

    it('extrae el N° de comprobante incluso cuando tesseract corrompe la palabra "comprobante" (caso real, Pichincha)', () => {
        // Texto real capturado en producción (intake ec2af535, jul-2026): tesseract lee
        // "comprobante" como "comprobarie"/"comprobarte"/"comprabarie" según la imagen,
        // pero el prefijo "compr" siempre sobrevive.
        const OCR_GARBLED_PICHINCHA = `
1 BANCO PICHINCHA
¡Transferencia exitosa!
$ 80.00
A Andrade Velez Nixon Josue
El 12 de mayo de 2026
De Andrade Velez Nixon Josue
Cuerracestiro 7 0824
Barco cestiro Banco Pichincha
Cirio ariger 35815
N co comprobarie 26139426
Verificar la transacción con este OR.
`;
        const parsed = parseReceiptText(OCR_GARBLED_PICHINCHA);
        expect(parsed.transactionId).toBe('26139426');
    });

    it('extrae el N° de comprobante por posición cuando ni el prefijo "compr" sobrevive (caso real, Pichincha)', () => {
        // Texto real capturado en producción (intake 230e649d, jul-2026): tesseract lee
        // "N° de comprobante" como "N cocamprobarte" -- ni "comprobante" ni "compr"
        // sobreviven, pero la línea "Verificar la transacción..." sí se lee bien y
        // siempre viene justo después del N° de comprobante en este formato.
        const OCR_HEAVILY_GARBLED_PICHINCHA = `
' BANCO PICHINCHA
¡Transferencia exitosa!
$ 145.00
A Andrade Velez Nixon Josue
El 01 de julio de 2026
De Andrade Leones Nilson Ruben
Cuerracestiro 7 0824
Barco cestira Banco Pichincha
CLEriro ariger 2:57 2000
N cocamprobarte 74527382
Verificar la transacción con este OR.
`;
        const parsed = parseReceiptText(OCR_HEAVILY_GARBLED_PICHINCHA);
        expect(parsed.transactionId).toBe('74527382');
    });

    it('extrae el N° de comprobante por posición aunque haya una línea "Motivo: Transferencia" de por medio (caso real, ago-2026)', () => {
        // Texto real capturado en producción (intake 283872a7): entre el N° de
        // comprobante corrompido y "Verificar la transacción..." apareció una línea
        // extra ("Mativa Transferencia", OCR corrompido de "Motivo: Transferencia")
        // que no estaba en el caso anterior -- lines[verifyIdx - 1] apuntaba a esa
        // línea intermedia (sin dígitos) y el comprobante quedaba sin transactionId,
        // aunque el número estuviera dos líneas arriba del ancla.
        const OCR_WITH_MOTIVO_LINE = `
' BANCO PICHINCHA
¡Transferencia exitosa!
$ 80.50
A Andrade Velez Nixon Josue
El 14 de agosto de 2026
De Nixon Andrade
Cuerracestira 2 0824
Barco cestira Banco Pichincha
CuErro anger 15315
N cocamprobarte 65478594
Mativa Transferencia
Verificar la transacción con este OR.
`;
        const parsed = parseReceiptText(OCR_WITH_MOTIVO_LINE);
        expect(parsed.transactionId).toBe('65478594');
    });

    it('no inventa un N° de comprobante cuando el texto no menciona nada parecido a "comprobante"', () => {
        const NO_TX_ID_TEXT = `
BANCO PICHINCHA
¡Transferencia exitosa!
$ 20.00
A Andrade Velez Nixon Josue
El 06 de julio de 2026
`;
        const parsed = parseReceiptText(NO_TX_ID_TEXT);
        expect(parsed.transactionId).toBe('');
    });
});

describe('classifyReceipt', () => {
    it('clasifica una captura de app con campos completos como app_screenshot de alta confianza', () => {
        const parsed = parseReceiptText(GUAYAQUIL_APP);
        const classification = classifyReceipt(GUAYAQUIL_APP, parsed);

        expect(classification.receiptType).toBe('app_screenshot');
        expect(classification.confidenceScore).toBeGreaterThan(0.9);
    });

    it('clasifica una foto de depósito físico como physical_photo con confianza intermedia', () => {
        const parsed = parseReceiptText(PHYSICAL_DEPOSIT);
        const classification = classifyReceipt(PHYSICAL_DEPOSIT, parsed);

        expect(classification.receiptType).toBe('physical_photo');
        expect(classification.confidenceScore).toBeGreaterThan(0.4);
        expect(classification.confidenceScore).toBeLessThan(1);
    });

    it('mantiene la confianza por debajo del umbral de auto-aplicación cuando falta el nombre, aun con banco/monto/fecha correctos', () => {
        const parsed = parseReceiptText(PACIFICO_APP);
        const classification = classifyReceipt(PACIFICO_APP, parsed);

        // El nombre pesa más que banco/N° de comprobante en el score justamente para
        // que un comprobante sin forma de cruzar identidad no califique como alta
        // confianza solo porque el resto de los campos se extrajeron bien.
        expect(classification.confidenceScore).toBeLessThan(0.7);
    });

    it('baja la confianza cuando faltan campos clave (comprobante sin nombre de remitente)', () => {
        const parsed = parseReceiptText(PRODUBANCO_APP);
        const classification = classifyReceipt(PRODUBANCO_APP, parsed);

        expect(classification.confidenceScore).toBeLessThan(1);
    });
});

describe('masked destination accounts in bank OCR',()=>{
    it.each(['*** *** 0824','***-***-0824','xxxx 0824','•••• 0824'])('preserves the explicit mask and its visible suffix: %s',account=>{
        const parsed=parseReceiptText(PICHINCHA_APP.replace('*** *** 0824', account));
        expect(parsed.destinationAccount.replace(/-/g,'')).toMatch(/^[*xX•]+0824$/);
        expect(parsed.originAccount).toBe('1111223333');
    });
});


it('preserves the printed four-digit destination with its recipient name', () => {
    const parsed = parseReceiptText(PICHINCHA_APP.replace('*** *** 0824', '0824'));
    expect(parsed.destinationAccount).toBe('0824');
    expect(parsed.destinationName).toBe('Andrade Velez Nixon Josue');
    expect(parsed.amount).toBe(20.5);
    expect(parsed.transactionId).toBe('40000001');
});

it('recovers a Pichincha recipient abbreviated in the second OCR pass without inventing the missing name', () => {
    const text = `BANCO PICHINCHA
¡Transferencia exitosa!
$ 41.00
A Andrade Velez Nixon |...
El 08 de octubre de 2026
De Delgado Estrella Mari...
Cuenta cestiro 2 0824
N ce comprobante 75967069
Cuenta destino: 0824
Nombre: Andrade Velez Nixon J...`;
    const parsed = parseReceiptText(text);
    expect(parsed.destinationAccount).toBe('0824');
    expect(parsed.destinationName).toBe('Andrade Velez Nixon J...');
    expect(parsed.amount).toBe(41);
    expect(parsed.date).toBe('2026-10-08');
    expect(parsed.transactionId).toBe('75967069');
});


it.each(['Cuerracestiro 7 0824', 'Currracestira 0824', 'Cuerracestira 2 0824', 'Cierra cestira 2 0824', 'Cuertacestira 0824'])('recovers the destination suffix from the known pale Pichincha label: %s', label => {
    const parsed = parseReceiptText(PICHINCHA_APP.replace('Cuenta destino\n*** *** 0824', label));
    expect(parsed.destinationAccount).toBe('0824');
    expect(parsed.destinationName).toBe('Andrade Velez Nixon Josue');
});

it('lee el comprobante de Pichincha cuyo destino el OCR convirtió en "Cierra cestira" (caso real, 04-nov-2026)', () => {
    const text = `* BANCO PICHINCHA
¡Transferencia exitosa!
$ 20.50
A Andrade Velez Nixon Josue
El 04 de noviembre de 2026
De Andrade Leones Jenny Maribel
Cierra cestira 2 0824
CLErtTa ONE 221537 5157
N.cocomprobarta 313092949
* - - 1`;
    const parsed = parseReceiptText(text);
    expect(parsed.destinationAccount).toBe('0824');
    expect(parsed.destinationName).toBe('Andrade Velez Nixon Josue');
    expect(parsed.transactionId).toBe('313092949');
    expect(parsed.date).toBe('2026-11-04');
});

it('lee el N° de comprobante aunque el OCR ponga una barra vertical antes del número (caso real, oct-2026)', () => {
    const text = `BANCO PICHINCHA
$ 236.83
. El 15 de octubre de 2026 -
N. de comprobante | 73617841`;
    expect(parseReceiptText(text).transactionId).toBe('73617841');
});

it('ancla el N° por posición también con "Verificala transacción" (sin la r)', () => {
    const text = `BANCO PICHINCHA
$ 20.00
El 15 de octubre de 2026
N xq cmprbnt 73617841
— Verificala transacción con est 2QR |`;
    expect(parseReceiptText(text).transactionId).toBe('73617841');
});

it('lee el destino de Pichincha cuando el OCR convierte «Cuenta destino» en «Cuertacestira» (caso real, 14-dic-2026)', () => {
    const text = `1 BANCO PICHINCHA
¡Transferencia exitosa!
$ 108,85
A Andrade Velez Nixon Josue
El 14 de diciembre de 2026
De Perez Lopez Ana Maria
Cuertacestira 0824
Barco cestira Banco Pichincha
CLErtTa ONE 2206112208
N.cocomprobarta 168749567
Verificar la transacción con este OR.`;
    const parsed = parseReceiptText(text);
    expect(parsed.destinationAccount).toBe('0824');
    expect(parsed.destinationName).toBe('Andrade Velez Nixon Josue');
    expect(parsed.amount).toBe(108.85);
    expect(parsed.transactionId).toBe('168749567');
});

it('does not extract a suffix from a longer account on a corrupted destination line', () => {
    const parsed = parseReceiptText(PICHINCHA_APP.replace('Cuenta destino\n*** *** 0824', 'Cuerracestiro 9999990824'));
    expect(parsed.destinationAccount).toBe('');
});

// Auditoría OCR de dic 2026 contra los comprobantes guardados en producción (textos reales,
// datos personales cambiados).
describe('lecturas OCR rotas de comprobantes reales', () => {
    const pichinchaApp = (destinationLine: string) => `' BANCO PICHINCHA
¡Transferencia exitosa!
$ 20,50
A Andrade Velez Nixon Josue
El 06 de jullo de 2026
De Perez Lopez Ana Maria
${destinationLine}
Barco cestira Banco Pichincha
CLEriro ariger 221537 5157
N ce comprobarie 63901865
Verificar la transacción con este OR.`;

    it.each(['Crrrracestiroa 20824', 'Crerta cestiro 0824', 'Cierta cestiro 2 0824', 'CtePIAa Cstipo 7 0824', 'Cierra costiro 2: 0824', 'Currracestiro 20824'])(
        'toma la cuenta destino de la línea anterior a «Banco destino»: %s',
        (line) => {
            const parsed = parseReceiptText(pichinchaApp(line));
            expect(parsed.destinationAccount).toBe('0824');
            expect(parsed.transactionId).toBe('63901865');
        },
    );

    it('no toma una cuenta larga ni una línea sin etiqueta como cuenta destino', () => {
        expect(parseReceiptText(pichinchaApp('Crrrracestiroa 9999990824')).destinationAccount).toBe('');
        expect(parseReceiptText(pichinchaApp('20824')).destinationAccount).toBe('');
    });

    it('reconoce Pichincha cuando el OCR rompe el nombre del banco', () => {
        expect(parseReceiptText('BANCO PICMINCIA\n¡Transferencia exitosa!\n$ 20,00').bankName).toBe('Banco Pichincha');
        expect(parseReceiptText('BANCO ESCMINCHA CA.\nCUENTA DE AHORROS\nEfectivo. .: 176.50').bankName).toBe('Banco Pichincha');
        expect(parseReceiptText('Bancodestino BancoPichincaa').bankName).toBe('Banco Pichincha');
        expect(parseReceiptText('BANCO PRODUBANCO\nTransferencia $ 20,00').bankName).toBe('Produbanco');
    });

    it.each([
        ['2026/ju1./11 07:54', '2026-07-11'],
        ['2026/ag0./13 17:49', '2026-08-13'],
        ['2026/0t ./13 15:99', '2026-10-13'],
        ['2026/n0v,/12 12:51', '2026-11-12'],
        ['2026/sep./11 12:47', '2026-09-11'],
    ])('lee la fecha del recibo térmico de depósito: %s', (fecha, iso) => {
        const parsed = parseReceiptText(`BANCO PICHINCHA C.A.\nDEPOSITO\nCUENTA DE AHORROS\nEfectivo..: 204.84\nDocumento. : 092359\nFecha.....: ${fecha}\nControl...: 32256873`);
        expect(parsed.date).toBe(iso);
    });

    it('no adivina un mes ambiguo («ju» puede ser junio o julio)', () => {
        expect(parseReceiptText('Fecha.....: 2026/ju./11 07:54').date).toBe('');
    });

    it('lee el N.º de documento aunque la D salga como P', () => {
        expect(parseReceiptText('BANCO PICHINCHA C.A.\nDEPOSITO\nEfectivo. 176.50\npocumento : 084807\nControl... 49857804').transactionId).toBe('084807');
    });
});
