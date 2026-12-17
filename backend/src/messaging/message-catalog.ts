/** Copy shared by WhatsApp flows. Financial facts are supplied by their owning service. */
import { isExtraAccountLabel } from '../groups/extra-account';
import { fromCents, roundMoney, toCents } from '../common/money';

// Formato ÚNICO de dinero en WhatsApp: punto decimal y coma de miles ($4,800.50), igual
// que el panel del socio y los comprobantes bancarios. Antes el cierre anual usaba
// "$4.800,50" (es-EC) y el resto "$4800.50": el mismo socio veía dos formatos.
const usd = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (value: number): string => {
  const n = Number(value);
  return `${n < 0 ? '-' : ''}$${usd.format(Math.abs(n))}`;
};

// Fecha dd/mm/aaaa en hora de Ecuador. Nunca getDate()/getMonth(): el servidor corre en
// UTC y un vencimiento guardado como fin del día 15 en Ecuador es el 16 en UTC.
export const ecDate = (value: Date | string): string =>
  new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value));

/** "dd/mm" en hora de Ecuador, para listas donde el año ya está claro. */
export const ecDayMonth = (value: Date | string): string => ecDate(value).slice(0, 5);

// Names, group labels and admin-entered reasons must never inject WhatsApp formatting.
export const safeInline = (
  value: string | null | undefined,
  fallback = '',
): string =>
  String(value ?? '')
    .replace(/[\r\n\t*_~`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || fallback;

export const title = (label: string): string => `*SOMA · ${label}*`;

export const hello = (firstName: string): string =>
  `Hola, ${safeInline(firstName, 'socio')}.`;

/**
 * Quién lee un aviso sobre un socio (messaging/recipients.ts): sin `recipientName` es el
 * propio socio; con él, su jefe de familia; con `isSoma`, el responsable de SOMA.
 */
export interface NoticeReader {
  recipientName?: string | null;
  isSoma?: boolean;
}

/** «Hola, Eva.» · «Hola, Ana. Te escribimos por Eva.» · «… como responsable de SOMA…». */
/**
 * Cómo se nombra al socio en un aviso que lee otra persona. Una cuenta adicional
 * («Cuenta 2», docs/cuenta-adicional.md) la lee su dueño: «tu cuenta 2», o «tu cuenta «Mateo»»
 * si el administrador le puso nombre.
 */
export function memberMention(firstName: string | null | undefined, fallback = 'tu familiar'): string {
  const name = String(firstName || '').trim();
  if (!isExtraAccountLabel(name)) return safeInline(name, fallback);
  // «Cuenta 2» → «tu cuenta 2»; un nombre elegido («Cuenta Mateo») → «tu cuenta «Mateo»».
  const label = name.replace(/^Cuenta\s+/, '');
  return /^\d+$/.test(label) ? `tu cuenta ${label}` : `tu cuenta «${safeInline(label, label)}»`;
}

export function noticeGreeting(input: { firstName: string } & NoticeReader): string {
  if (input.isSoma) {
    return `Hola, ${safeInline(input.recipientName || '', 'responsable')}. Te escribimos como responsable de SOMA, que ahorra en el grupo.`;
  }
  if (input.recipientName) {
    return `Hola, ${safeInline(input.recipientName, 'socio')}. Te escribimos por ${memberMention(input.firstName)}.`;
  }
  return hello(input.firstName);
}

/** La cuenta del grupo que recibe los pagos (Configuración → Comprobantes por WhatsApp). */
export interface PayTo {
  account?: string | null;
  holder?: string | null;
}

/** Lee la cuenta guardada en `modules_config.receipts` (número y titular). */
export function payToFromConfig(modulesConfig: unknown): PayTo | null {
  const receipts = (modulesConfig as { receipts?: { destinationAccount?: unknown; destinationName?: unknown } } | null | undefined)?.receipts;
  const text = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
  const account = text(receipts?.destinationAccount).replace(/\D/g, '');
  if (!account) return null;
  const holder = text(receipts?.destinationName).trim();
  return { account, holder: holder || null };
}

/**
 * «*Cuenta para pagar:* N.º 2200000000, a nombre de Ana Pérez.» Solo si la cuenta está
 * registrada; si no, null y el mensaje no la menciona.
 */
export function payToLine(payTo: PayTo | null | undefined): string | null {
  const account = String(payTo?.account ?? '').replace(/\D/g, '');
  if (!account) return null;
  const holder = safeInline(payTo?.holder);
  return `*Cuenta para pagar:* N.º ${account}${holder ? `, a nombre de ${holder}` : ''}.`;
}

/** El aviso lo lee otra persona (jefe o responsable de SOMA), no el socio. */
export const readByOther = (reader: NoticeReader): boolean => !!reader.isSoma || !!reader.recipientName;

export type AccessMessageType =
  | 'success' | 'verified' | 'notfound' | 'approval' | 'recovery' | 'activation' | 'phone_mismatch' | 'device_link'
  | 'phone_change' | 'phone_changed';

export function buildAccessMessage(
  type: AccessMessageType,
  input: { firstName: string; otp?: string; phoneHint?: string },
): string {
  const greeting = hello(input.firstName);
  switch (type) {
    case 'success':
      return [
        title('Número verificado'),
        greeting,
        'Tu número de WhatsApp quedó verificado.',
        'Ahora la administración revisará tu registro. Te avisaremos por aquí cuando puedas ingresar a SOMA.',
      ].join('\n\n');
    case 'verified':
      return [
        title('Verificación registrada'),
        greeting,
        'Este número ya estaba verificado. No necesitas repetir el proceso.',
        'Si todavía no puedes ingresar, espera la aprobación de tu cuenta por la administración.',
      ].join('\n\n');
    case 'notfound':
      return [
        title('Cuenta no encontrada'),
        'No encontramos ninguna cuenta registrada con esa cédula.',
        'Revisa que los 10 dígitos estén bien escritos. Si todavía no te registras, hazlo en bancasoma.online y luego vuelve a enviar tu cédula. Si ya te registraste, consulta con la administración.',
      ].join('\n\n');
    case 'approval':
      return [
        title('Cuenta aprobada'),
        greeting,
        'Tu cuenta ya está activa. Puedes ingresar en bancasoma.online.',
        'Si necesitas ayuda para acceder, responde a este mensaje.',
      ].join('\n\n');
    case 'recovery':
      if (!input.otp || !/^\d{6}$/.test(input.otp))
        throw new Error('El código de recuperación debe tener 6 dígitos');
      return [
        title('Recuperar acceso'),
        greeting,
        `Tu código de recuperación es *${input.otp}*.`,
        'Vence en *15 minutos*. No lo compartas con nadie. Si no solicitaste este código, ignora este mensaje y avisa a la administración.',
      ].join('\n\n');
    case 'activation':
      if (!input.otp || !/^\d{6}$/.test(input.otp))
        throw new Error('El código de activación debe tener 6 dígitos');
      return [
        title('Activa tu cuenta'),
        greeting,
        `Tu código para activar tu cuenta es *${input.otp}*.`,
        'Escríbelo en la página de SOMA y crea tu nueva contraseña. Vence en *15 minutos*.',
        'No lo compartas con nadie: nadie de SOMA te lo pedirá. Si no lo solicitaste, ignora este mensaje y avisa a la administración.',
      ].join('\n\n');
    case 'device_link':
      // Vincular la app (docs/vincular-cuenta.md). Nunca lleva el nombre del celular: lo escribe
      // quien pide el código, y no debe poder mandar texto propio al WhatsApp del socio.
      if (!input.otp || !/^\d{6}$/.test(input.otp))
        throw new Error('El código para vincular debe tener 6 dígitos');
      return [
        title('Vincular tu celular'),
        input.firstName ? greeting : 'Hola.',
        `Tu código para vincular la app de SOMA es *${input.otp}*.`,
        'Escríbelo en la app. Vence en *10 minutos*.',
        'No lo compartas con nadie: nadie de SOMA te lo pedirá. Si no estás vinculando tu celular, ignora este mensaje y avisa a la administración.',
      ].join('\n\n');
    case 'phone_change':
      // Perfil → cambiar de WhatsApp (docs/perfil.md): el código llega al número NUEVO, que así
      // demuestra ser del socio. El anterior sigue registrado hasta que lo escriba.
      if (!input.otp || !/^\d{6}$/.test(input.otp))
        throw new Error('El código para cambiar de número debe tener 6 dígitos');
      return [
        title('Tu nuevo número'),
        greeting,
        `Tu código para usar este WhatsApp en SOMA es *${input.otp}*.`,
        'Escríbelo en tu perfil. Vence en *10 minutos*.',
        'No lo compartas con nadie: nadie de SOMA te lo pedirá. Si no estás cambiando tu número, ignora este mensaje.',
      ].join('\n\n');
    case 'phone_changed':
      // Aviso al número ANTERIOR: si no fue el socio, sabe que debe avisar.
      return [
        title('Cambiaste de número'),
        greeting,
        input.phoneHint && /^\d{2}$/.test(input.phoneHint)
          ? `Desde ahora SOMA te escribe al número que termina en *${input.phoneHint}*. A este ya no llegarán tus avisos.`
          : 'Desde ahora SOMA te escribe a tu nuevo número. A este ya no llegarán tus avisos.',
        'Si no fuiste tú, avisa enseguida a la administración.',
      ].join('\n\n');
    case 'phone_mismatch':
      // La cédula existe, pero el mensaje no llegó desde el número registrado: no se verifica.
      return [
        title('Número distinto al registrado'),
        greeting,
        input.phoneHint && /^\d{2}$/.test(input.phoneHint)
          ? `Recibimos tu cédula, pero este WhatsApp no es el número que registraste en SOMA (termina en *${input.phoneHint}*).`
          : 'Recibimos tu cédula, pero no pudimos confirmar que este WhatsApp sea el número que registraste en SOMA.',
        'Envía el mensaje desde el número que pusiste en tu registro. Si cambiaste de número, avisa a la administración para actualizarlo.',
      ].join('\n\n');
  }
}

export type ReceiptMessageType = 'receipt_processing_failed';

export interface ReceiptMessageInput {
  firstName: string;
  groupName?: string;
}

/**
 * Único aviso al socio cuando su comprobante no se registra: la foto no se pudo leer y
 * puede mandar otra. Nunca se le dice que quedó «en revisión» (decisión del usuario,
 * 2026-12-14: confundía); lo que no se registra solo lo ve la administración.
 */
export function buildReceiptMessage(
  _type: ReceiptMessageType,
  input: ReceiptMessageInput,
): string {
  return [
    title('Comprobante recibido'),
    input.groupName ? `Grupo: ${safeInline(input.groupName)}` : null,
    hello(input.firstName),
    'Recibimos tu comprobante, pero no pudimos leer el monto con claridad (la foto puede estar borrosa o cortada). *Tu pago todavía no está registrado.*',
    'Guarda el comprobante y, si puedes, envía una captura más nítida donde se vea completo.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export interface ReceiptConfirmationInput {
  /** Quien recibe el mensaje. */
  firstName: string;
  groupName?: string;
  reference?: string | null;
  /** Total aplicado a las personas de este mensaje (incluye multas). */
  amount: number;
  /** Parte del total que pagó multas. */
  fineAmount?: number;
  /** Reparto por persona; con una sola persona no se lista. */
  people: { name: string; amount: number }[];
  /** Lo que esas personas aún deben hasta el mes actual (sin cuotas futuras), multas incluidas. */
  pendingAmount: number;
  /** Parte de pendingAmount que son multas por atraso. */
  pendingFineAmount?: number;
  /** Parte del total que fue depósito de ahorro extra (grupos 2027+, docs/ahorro-extra.md). */
  extraSavingsAmount?: number;
  /**
   * Lo próximo que vence después de este mes (la fecha más cercana y lo que vence ese día),
   * para quien quedó al día. `null` = ya no le queda nada por pagar en el grupo; sin el
   * campo no se dice nada del futuro (nunca se inventan «cuotas de los próximos meses»).
   */
  nextDue?: { amount: number; dueDate: Date | string } | null;
  /**
   * Solo para un socio suspendido: meses que quedan hasta diciembre, contando el actual
   * (`suspendedMonthsLeft`). Entonces `pendingAmount` es TODO lo que le falta, no solo
   * hasta este mes, y el cierre del mensaje habla de terminar de pagar la deuda.
   */
  suspendedMonthsLeft?: number;
}

/**
 * El próximo vencimiento de una lista de cargos por pagar: el día más cercano (en Ecuador) y
 * lo que falta de todo lo que vence ese día. `null` si no queda nada.
 */
export function nextDueFrom(charges: Array<{ dueDate: Date; pending: number }>): { amount: number; dueDate: Date } | null {
  const open = charges.filter((c) => c.pending > 0.004);
  if (!open.length) return null;
  const day = (d: Date) => ecDate(d).split('/').reverse().join('-');
  const first = open.reduce((min, c) => (day(c.dueDate) < min ? day(c.dueDate) : min), day(open[0].dueDate));
  const same = open.filter((c) => day(c.dueDate) === first);
  return {
    amount: fromCents(same.reduce((sum, c) => sum + toCents(c.pending), 0)),
    dueDate: same.reduce((max, c) => (c.dueDate > max ? c.dueDate : max), same[0].dueDate),
  };
}

/** Meses que quedan hasta diciembre contando el actual (mismo divisor que el recordatorio semanal). */
export function suspendedMonthsLeft(periodKey: string): number {
  const month = Number(periodKey.slice(5, 7));
  return Math.max(1, 13 - (Number.isFinite(month) && month >= 1 ? month : 12));
}

/**
 * Confirmación de un pago registrado (manual o automático). Es el texto que se ENVÍA:
 * ChargesService.notifyReceiptStatus lo usa tal cual y la galería del panel lo muestra.
 */
export function buildReceiptConfirmationMessage(
  input: ReceiptConfirmationInput,
): string {
  if (!Number.isFinite(input.amount) || input.amount < 0)
    throw new Error('El importe aplicado es obligatorio');
  const several = input.people.length > 1;
  const names = input.people.map((p) => safeInline(p.name, 'socio'));
  const settled = !(input.pendingAmount > 0.004);
  const extra = input.extraSavingsAmount && input.extraSavingsAmount > 0.004 ? input.extraSavingsAmount : 0;
  const onlyExtra = extra > 0 && Math.abs(extra - input.amount) < 0.005;
  const reference = input.reference ? ` Número de comprobante: ${safeInline(input.reference)}.` : '';
  const lines: (string | null)[] = [
    title(onlyExtra ? 'Ahorro extra registrado' : settled ? (input.suspendedMonthsLeft !== undefined ? 'Pago registrado · deuda pagada' : 'Pago registrado') : 'Pago registrado · queda saldo'),
    input.groupName ? `Grupo: ${safeInline(input.groupName)}` : null,
    hello(input.firstName),
    onlyExtra
      ? `Registramos tu depósito de ahorro extra de *${money(input.amount)}*.${reference} Desde el próximo préstamo o actividad del grupo empieza a ganar interés.`
      : `Registramos un pago de *${money(input.amount)}*.${reference}`,
  ];
  if (extra > 0 && !onlyExtra) lines.push(`De ese monto, ${money(extra)} van a tu ahorro extra.`);
  if (several)
    lines.push(
      ['Se repartió así:', ...input.people.map((p, i) => `• ${names[i]}: ${money(p.amount)}`)].join('\n'),
    );
  if (input.fineAmount && input.fineAmount > 0.004)
    lines.push(`De ese monto, ${money(input.fineAmount)} fue de multa por atraso.`);
  const who = several ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : null;
  if (input.suspendedMonthsLeft !== undefined) {
    // Socio suspendido: su deuda no tiene cuotas por mes, así que se dice el total que le
    // falta y cuánto por mes alcanza para terminar en diciembre (igual que el recordatorio
    // de los lunes, buildSuspendedDebtReminderMessage).
    const months = Math.max(1, input.suspendedMonthsLeft);
    if (settled) lines.push(`✅ ${who ? `${who} terminaron` : 'Terminaste'} de pagar la deuda con el grupo. Gracias.`);
    else
      lines.push(
        `*${who ? `Entre ${who} todavía falta` : 'Todavía te falta'} pagar ${money(input.pendingAmount)} en total.*` +
          (input.pendingFineAmount && input.pendingFineAmount > 0.004
            ? ` Incluye ${money(input.pendingFineAmount)} de multa por atraso.`
            : ''),
        months > 1
          ? `Para terminar hasta diciembre, son unos *${money(roundMoney(input.pendingAmount / months))}* por mes en los ${months} meses que quedan, contando este.`
          : 'Este mes es el último para terminar de pagarla.',
        'Puedes ver el detalle en SOMA.',
      );
    return lines.filter(Boolean).join('\n\n');
  }
  if (settled) {
    // Solo se habla del futuro con datos: el próximo vencimiento real o que ya no queda nada.
    const next = input.nextDue;
    if (next === null)
      lines.push(`✅ ${who ? `${who} ya no tienen` : 'Ya no tienes'} nada más por pagar en este grupo.`);
    else if (next && next.amount > 0.004)
      lines.push(
        `✅ ${who ? `${who} quedan` : 'Quedas'} al día. ${who ? 'Su' : 'Tu'} próximo pago es de ${money(next.amount)} y vence el ${ecDate(next.dueDate)}.`,
      );
    else lines.push(`✅ ${who ? `${who} quedan` : 'Quedas'} al día.`);
  }
  else
    lines.push(
      `*${who ? `Entre ${who} todavía queda` : 'Todavía te queda'} por pagar hasta este mes: ${money(input.pendingAmount)}.*` +
        (input.pendingFineAmount && input.pendingFineAmount > 0.004
          ? ` Incluye ${money(input.pendingFineAmount)} de multa por atraso.`
          : ''),
      'Puedes ver el detalle de cada valor en SOMA.',
    );
  return lines.filter(Boolean).join('\n\n');
}

/**
 * El teléfono está en más de un grupo y nada indicó a cuál va el pago: se pregunta. La
 * respuesta (el número, el año o «SOMA») la lee ReceiptGroupChoiceService.
 */
export function buildReceiptGroupQuestionMessage(input: {
  firstName: string;
  amount: number;
  reference?: string | null;
  options: string[];
}): string {
  return [
    title('¿Para qué grupo es este pago?'),
    hello(input.firstName),
    `Recibimos tu comprobante por *${money(input.amount)}*` +
      (input.reference ? ` (número ${safeInline(input.reference)})` : '') +
      '. Como estás en más de un grupo, necesitamos saber a cuál va:',
    input.options.map((option, index) => `*${index + 1}* · ${safeInline(option)}`).join('\n'),
    'Responde solo con el número. Si es para más de un grupo, escríbelo y lo revisa la administración.',
  ].join('\n\n');
}

/**
 * Primer mensaje en el canal de administración, al vincularlo con su código
 * (docs/canal-de-administracion.md).
 */
export function buildAdminChannelLinkedMessage(): string {
  return [
    title('Canal de administración'),
    'Desde ahora los avisos de administración llegan a este grupo: comprobantes por revisar, solicitudes de préstamo y de retiro, socios para suspender, multas del día, revisión de cuentas y el estado del servidor.',
    'Tus recordatorios de pago como socio siguen llegando por el chat privado.',
    'Escribe *pendientes* aquí para ver lo que falta cobrar este mes.',
  ].join('\n\n');
}

/** Prueba del canal de administración, enviada desde el panel. */
export function buildAdminChannelTestMessage(): string {
  return [title('Prueba del canal'), 'Si lees esto, los avisos de administración llegan bien a este grupo.'].join('\n\n');
}

/** Confirmación al administrador cuando se envía el código de un grupo en un grupo de WhatsApp. */
export function buildWhatsappGroupLinkMessage(input: { groupName?: string; code?: string }): string {
  if (input.groupName) {
    return [
      title('Grupo de WhatsApp vinculado'),
      `Los comprobantes que lleguen por ese grupo de WhatsApp se registrarán en *${safeInline(input.groupName)}*, aunque quien los mande esté también en otro grupo.`,
    ].join('\n\n');
  }
  return [
    title('No se vinculó el grupo'),
    `El código ${safeInline(input.code || '')} no corresponde a ningún grupo. Revísalo en la tarjeta del grupo en SOMA (Grupos) o en Configuración → Grupo de WhatsApp.`,
  ].join('\n\n');
}

/** Cierra la promesa del aviso de revisión cuando la administración descarta el comprobante. */
export function buildReceiptDismissedMessage(input: {
  firstName: string;
  amount?: number | null;
  reason?: string | null;
  groupName?: string;
}): string {
  return [
    title('Comprobante revisado'),
    input.groupName ? `Grupo: ${safeInline(input.groupName)}` : null,
    hello(input.firstName),
    `La administración revisó tu comprobante${input.amount ? ` por ${money(input.amount)}` : ''} y *no lo registró como un pago nuevo*.`,
    `Motivo: ${safeInline(input.reason, 'No especificado')}.`,
    'Si crees que es un error, consulta con la administración del grupo.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildVoucherReversalMessage(input: {
  firstName: string;
  amount: number;
  reason?: string;
  groupName?: string;
  /**
   * El pago cubría a varias personas cuyos avisos llegan a este teléfono: UN mensaje con el
   * total y la parte de cada una (antes llegaba uno por persona). `own` = quien lee.
   */
  people?: Array<{ name: string; amount: number; own?: boolean }>;
} & NoticeReader): string {
  if (input.people && input.people.length > 1) {
    return [
      title('Pago anulado'),
      input.groupName ? `Grupo: ${safeInline(input.groupName)}` : null,
      hello(input.recipientName || input.firstName),
      `La administración anuló el registro de un pago de *${money(input.amount)}*. Cubría:\n` +
        input.people.map((p) => `• ${p.own ? 'Tú' : safeInline(p.name, 'Socio')}: ${money(p.amount)}`).join('\n'),
      'Ese dinero ya no cuenta como pagado, así que los valores que cubría vuelven a aparecer como pendientes.',
      `Motivo: ${safeInline(input.reason, 'No especificado')}.`,
      'Revisa el saldo actualizado en SOMA. Si necesitas aclararlo, responde a este mensaje.',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  return [
    title('Pago anulado'),
    input.groupName ? `Grupo: ${safeInline(input.groupName)}` : null,
    noticeGreeting(input),
    `La administración anuló el registro de un pago de *${money(input.amount)}*. Ese dinero ya no cuenta como pagado en ${readByOther(input) ? `la cuenta de ${safeInline(input.firstName, 'tu familiar')}` : 'tu cuenta'}, así que los valores que cubría vuelven a aparecer como pendientes.`,
    `Motivo: ${safeInline(input.reason, 'No especificado')}.`,
    `Revisa ${readByOther(input) ? 'el' : 'tu'} saldo actualizado en SOMA. Si necesitas aclararlo, responde a este mensaje.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildAdminReceiptAlertMessage(input: {
  memberName: string;
  amount?: number;
  reason: string;
}): string {
  if (
    input.amount !== undefined &&
    (!Number.isFinite(input.amount) || input.amount < 0)
  ) {
    throw new Error('El importe del comprobante debe ser válido');
  }
  return [
    title('Comprobante para revisión'),
    `Socio: ${safeInline(input.memberName, 'Sin identificar')}`,
    input.amount === undefined
      ? null
      : `Importe declarado: ${money(input.amount)}`,
    `Motivo: ${safeInline(input.reason, 'No especificado')}`,
    'Revisa el comprobante en Pagos antes de aprobarlo o rechazarlo. El importe declarado no confirma un pago aplicado.',
  ]
    .filter(Boolean)
    .join('\n\n');
}
