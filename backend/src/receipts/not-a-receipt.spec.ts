import { parseReceiptText } from '../charges/receipt-parser';
import { detectNotAReceipt } from './not-a-receipt';

// Textos OCR reales de producción (datos personales cambiados).
const LOGIN_SCREEN = `Ingresa tus credenciales para acceder a
tu cuenta.
USUARIO O CÉDULA
—. 0900000000
CONTRASEÑA ¿Olvidaste tu contraseña?
O Debes verificar tu número de
WhatsApp primero. "ui
Iniciar Sesión >
Cl O <`;

const MEMBER_DASHBOARD = `20:00 NT a Y 7)
(A *s bancasoma.online/d + (3) :
SOMA (> Salir
Lunes, 7 de diciembre
LA e.
Hola, Ana
Estás en 1 grupo. Entra a uno para ver lo que
debes y lo que ahorraste.
o Instala SOMA en tu celular Xx
Ábrela desde tu pantalla de
inicio, como una app.
MIS GRUPOS
Ciclo 2027
Grupo de Ahorro y Crédito
2027
22 30 socios
Entrar al grupo >
E“ O <`;

const INTEREST_TABLE = `- (o EA memo ON ART 7A
$805,64 $30,99 s20,14 $310
$30,99 $196.57
“ ANA MARIA PEREZ LOPEZ $i1a302 — $140,00 [ETE - 32558 m2) ar ,
$30,98 =>. $196,57
JUAN CARLOS SOLIS MERA $120,00 $140,00 > GUMPLL Gs - E2onU MED aL
QUITA YA
$30,09
: LUIS PEDRO VERA LOOR $14,090 $0,00 € cumPLEss% - 255802) sr $56.57
squrar va s
$30,090 $196.57
, ROSA ELENA MORA DIAZ $80,00 $140,00 E CUMPLE os - 325580 ar ,
$30,99 :=.. $1968,57
; MARIA JOSE VERA PAZ $59,58 — $140,00 (> GUMPLL OSA - S2obU to an -
QUITA A`;

const BANK_TRANSFER = `' BANCO PICHINCHA
¡Transferencia exitosa!
$ 20,50
A Perez Lopez Ana Maria
El 16 de julio de 2026
De Mora Diaz Rosa Elena
Cuenta destino 27 5039
Banco destino Banco Pichincha
Cuenta origen 2208010824
N. de comprobante 25541704
Verificar la transacción con este QR.`;

const CASH_DEPOSIT = `BANCO PICHINCHA C.A,
DEPOSITO
CUENTA DE AHORROS
Nombre CNB: COPITIENDA EXPRESS
Cuenta. ...: 2200024
Nombre....: PEREZ LOPEZ ANA MARIA
Efectivo..: 204.84
Moneda....: USD
Documento. : 092359
Fecha.....: 2026/n0v,/12 12:51
Control...: 32256873`;

const detect = (text: string) => detectNotAReceipt(text, parseReceiptText(text));

describe('detectNotAReceipt', () => {
    it('reconoce la pantalla de inicio de sesión de SOMA', () => {
        const verdict = detect(LOGIN_SCREEN);
        expect(verdict?.code).toBe('soma_app_screen');
        expect(verdict?.markers).toEqual(expect.arrayContaining(['iniciar sesión', 'usuario o cédula']));
    });

    it('reconoce el panel del socio (Mis grupos)', () => {
        expect(detect(MEMBER_DASHBOARD)?.code).toBe('soma_app_screen');
    });

    it('reconoce la tabla del reparto de interés aunque el OCR traiga montos', () => {
        const verdict = detect(INTEREST_TABLE);
        expect(verdict?.code).toBe('soma_app_screen');
    });

    it('nunca descarta una transferencia ni un depósito bancario', () => {
        expect(detect(BANK_TRANSFER)).toBeNull();
        expect(detect(CASH_DEPOSIT)).toBeNull();
    });

    it('no descarta una captura de SOMA que además trae señales de pago', () => {
        expect(detect(`${MEMBER_DASHBOARD}\nTransferencia exitosa`)).toBeNull();
        expect(detectNotAReceipt(MEMBER_DASHBOARD, { bankName: 'Banco Pichincha' })).toBeNull();
        expect(detectNotAReceipt(MEMBER_DASHBOARD, { transactionId: '123456' })).toBeNull();
    });

    it('no descarta una imagen ilegible ni una sola coincidencia casual', () => {
        expect(detect('')).toBeNull();
        expect(detect('E A A AS AD bi AX —- - $ 20')).toBeNull();
        expect(detect('Foto de mis grupos de la iglesia')).toBeNull();
    });
});
