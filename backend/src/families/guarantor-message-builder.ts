import { hello, money, safeInline, title } from '../messaging/message-catalog';

// Mensajes al aval (docs/familias-y-avales.md, docs/whatsapp-messages.md). Ejemplos en
// message-previews.ts.

/** Al aval cuando queda registrado como responsable de una persona del grupo. */
export function buildGuarantorAssignedMessage(input: { firstName: string; memberName: string; groupName: string }): string {
  const member = safeInline(input.memberName, 'la persona');
  return [
    title('Quedaste como aval'),
    hello(input.firstName),
    `En *${safeInline(input.groupName, 'tu grupo')}* quedaste como aval de *${member}*, que entra al grupo por invitación tuya.`,
    `Eso quiere decir que respondes por sus pagos: si al final no cubre lo que debe y su propio ahorro no alcanza, la diferencia se descuenta de tu ahorro.`,
    'Si no estás de acuerdo, avísale a la administración.',
  ].join('\n\n');
}

/** Al aval cuando la administración cubrió con su ahorro la deuda de su avalado. */
export function buildGuarantorChargedMessage(input: {
  firstName: string;
  memberName: string;
  groupName: string;
  fromGuarantor: number;
  fromMember: number;
  stillOwed: number;
}): string {
  const member = safeInline(input.memberName, 'la persona');
  const lines = [
    title('Se usó tu ahorro como aval'),
    hello(input.firstName),
    `*${member}*, a quien avalaste en *${safeInline(input.groupName, 'tu grupo')}*, dejó valores vencidos sin pagar.`,
  ];
  if (input.fromMember > 0) lines.push(`Primero se usó su propio ahorro: *${money(input.fromMember)}*.`);
  lines.push(`Como no alcanzó, se cubrieron *${money(input.fromGuarantor)}* con tu ahorro: ese valor se descuenta de lo que tienes ahorrado en el grupo.`);
  if (input.stillOwed > 0) lines.push(`Todavía queda una deuda vencida de *${money(input.stillOwed)}* que tu ahorro no alcanzó a cubrir.`);
  lines.push('Si tienes dudas, escríbele a la administración.');
  return lines.join('\n\n');
}
