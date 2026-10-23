/** Copy shared by WhatsApp flows. Financial facts are supplied by their owning service. */

export const money = (value: number): string => `$${Number(value).toFixed(2)}`;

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

const hello = (firstName: string): string =>
  `Hola, ${safeInline(firstName, 'socio')}.`;

export type AccessMessageType =
  'success' | 'verified' | 'notfound' | 'approval' | 'recovery';

export function buildAccessMessage(
  type: AccessMessageType,
  input: { firstName: string; otp?: string },
): string {
  const greeting = hello(input.firstName);
  switch (type) {
    case 'success':
      return [
        title('Número verificado'),
        greeting,
        'Tu número de WhatsApp quedó verificado. Tu cuenta está pendiente de revisión por la administración.',
        'Te avisaremos cuando puedas ingresar a SOMA.',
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
        'No encontramos una cuenta asociada a los datos enviados.',
        'Regístrate en bancasoma.online y vuelve a verificar tu número. Si ya te registraste, consulta con la administración.',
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
  }
}

export type ReceiptMessageType =
  | 'receipt_registered_full'
  | 'receipt_registered_partial'
  | 'receipt_processing_failed'
  | 'receipt_escalated';

export interface ReceiptMessageInput {
  firstName: string;
  amount?: number;
  pendingAmount?: number;
  paidFineAmount?: number;
  pendingFineAmount?: number;
  paidBy?: string;
  groupName?: string;
  periodLabel?: string;
}

export function buildReceiptMessage(
  type: ReceiptMessageType,
  input: ReceiptMessageInput,
): string {
  const greeting = hello(input.firstName);
  const group = input.groupName
    ? `Grupo: ${safeInline(input.groupName)}`
    : null;
  if (type === 'receipt_processing_failed') {
    return [
      title('Comprobante recibido'),
      group,
      greeting,
      'SOMA no pudo identificar el monto con seguridad. Puede ser por la calidad de la imagen o por un formato que todavía no reconocemos. *El pago todavía no está registrado.*',
      'Conserva el comprobante original. Si el monto se ve claramente, avisa a la administración; no necesitas reenviarlo repetidamente.',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  if (type === 'receipt_escalated') {
    return [
      title('Comprobante en revisión'),
      group,
      greeting,
      'El sistema sigue sin poder extraer el monto con seguridad. *El pago todavía no está registrado.*',
      'Avisamos a la administración para revisión manual. No necesitas enviarlo una tercera vez; te confirmaremos el resultado.',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  if (
    input.amount === undefined ||
    !Number.isFinite(input.amount) ||
    input.amount < 0
  )
    throw new Error('El importe aplicado es obligatorio');
  const lines = [
    title(
      type === 'receipt_registered_full'
        ? 'Pago registrado'
        : 'Pago parcial registrado',
    ),
  ];
  if (group) lines.push(group);
  lines.push(greeting, `*Aplicado a tu cuenta: ${money(input.amount)}*`);
  if (input.paidFineAmount && input.paidFineAmount > 0)
    lines.push(`Incluye ${money(input.paidFineAmount)} aplicados a multas.`);
  if (input.paidBy)
    lines.push(`Comprobante enviado por ${safeInline(input.paidBy)}.`);
  const scope = input.periodLabel
    ? ` hasta ${safeInline(input.periodLabel)}`
    : ' hasta el mes actual';
  if (type === 'receipt_registered_partial') {
    if (
      input.pendingAmount === undefined ||
      !Number.isFinite(input.pendingAmount) ||
      input.pendingAmount <= 0
    )
      throw new Error('El saldo pendiente debe ser positivo');
    lines.push(`*Saldo pendiente${scope}: ${money(input.pendingAmount)}*`);
    if (input.pendingFineAmount && input.pendingFineAmount > 0)
      lines.push(
        `De ese saldo, ${money(input.pendingFineAmount)} corresponde a una multa pendiente.`,
      );
    lines.push(
      'Revisa el detalle y los vencimientos en SOMA. Si el importe no coincide, responde a este mensaje.',
    );
  } else {
    lines.push(
      `No quedan cargos pendientes registrados${scope}. Los cargos futuros no están incluidos.`,
    );
    lines.push('Puedes revisar el detalle en SOMA.');
  }
  return lines.join('\n\n');
}

export function buildVoucherReversalMessage(input: {
  firstName: string;
  amount: number;
  reason?: string;
  groupName?: string;
}): string {
  return [
    title('Pago revertido'),
    input.groupName ? `Grupo: ${safeInline(input.groupName)}` : null,
    hello(input.firstName),
    `El registro de un comprobante por *${money(input.amount)}* fue revertido por la administración. Este importe ya no figura como pago aplicado.`,
    `Motivo: ${safeInline(input.reason, 'No especificado')}.`,
    'Revisa tus saldos actualizados en SOMA. Si necesitas aclararlo, responde a este mensaje.',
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
