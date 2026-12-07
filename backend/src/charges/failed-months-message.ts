// Textos de WhatsApp de los meses fallados (docs/meses-fallados.md). Constructores puros: los
// usa FailedMonthsService para enviar y message-previews.ts para la galería.
import { ecDate, money, safeInline, title, noticeGreeting, readByOther, type NoticeReader } from '../messaging/message-catalog';
import type { FailedItem } from './failed-months';
import { joinNames } from '../messaging/recipients';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "2027-03" → "marzo". */
export const monthName = (period: string): string => MONTHS[Number(period.slice(5, 7)) - 1] || period;

const CONCEPT: Record<string, string> = {
  fee: 'Cuota mensual',
  loan_capital: 'Cuota de préstamo (lo prestado)',
  loan_interest: 'Cuota de préstamo (interés)',
  loan_payment: 'Cuota de préstamo',
};

const itemLine = (item: FailedItem): string => {
  const concept = CONCEPT[item.type] || 'Cuota';
  const state = item.paidAt
    ? `vencía el ${ecDate(item.dueDate)} y se pagó el ${ecDate(item.paidAt)}`
    : `vencía el ${ecDate(item.dueDate)} y todavía está pendiente`;
  return `• ${concept} de ${money(item.amount)}: ${state}.`;
};

const months = (n: number): string => `${n} ${n === 1 ? 'mes' : 'meses'}`;

/** «Este pago de marzo no se completó…» o «Estos pagos de marzo no se completaron…». */
const failedLead = (period: string, count: number): string => count === 1
  ? `Este pago de *${monthName(period)}* no se completó hasta su fecha de vencimiento:`
  : `Estos pagos de *${monthName(period)}* no se completaron hasta su fecha de vencimiento:`;

/** Al socio: un mes quedó fallado, cuántos lleva y qué pasa al llegar al límite. */
export function buildFailedMonthMessage(input: NoticeReader & {
  firstName: string;
  groupName: string;
  period: string;
  items: FailedItem[];
  count: number;
  limit: number;
}): string {
  // Lo lee el jefe de familia o el responsable de SOMA: se habla del socio en tercera persona.
  const other = readByOther(input);
  const name = safeInline(input.firstName, 'tu familiar');
  const carries = other ? `${name} lleva` : 'Llevas';
  const account = other ? `la cuenta de ${name}` : 'tu cuenta';
  const remaining = input.limit - input.count;
  const consequence = remaining > 0
    ? remaining === 1
      ? `${carries} *${input.count} de ${input.limit}* meses con atraso este año. *${other ? 'Le' : 'Te'} queda uno:* si otro mes se paga tarde, la administración revisará la suspensión de ${account}.`
      : `${carries} *${input.count} de ${input.limit}* meses con atraso este año. Al llegar a ${input.limit}, la administración revisa la suspensión de la cuenta.`
    : `${carries} *${months(input.count)}* con atraso este año y el límite del grupo es ${input.limit}. La administración revisará la suspensión de ${account} y se comunicará contigo.`;
  return [
    title('Mes con atraso'),
    `Grupo: ${safeInline(input.groupName)}`,
    noticeGreeting(input),
    failedLead(input.period, input.items.length),
    input.items.map(itemLine).join('\n'),
    consequence,
    other
      ? 'Para no sumar más meses, las cuotas tienen que pagarse hasta el día de vencimiento. Si ya se pagó a tiempo y es un error, responde a este mensaje con el comprobante.'
      : 'Para no sumar más meses, paga tus cuotas hasta el día de vencimiento. Si ya pagaste a tiempo y es un error, responde a este mensaje con tu comprobante.',
  ].join('\n\n');
}

export interface FailedMonthEntry {
  /** Nombre de la persona del aviso; `own` = es quien lee el mensaje. */
  firstName: string;
  own: boolean;
  period: string;
  items: FailedItem[];
  count: number;
}

/**
 * UN mensaje para quien responde por varias personas (jefe de familia con sus dependientes,
 * responsable de SOMA): cada mes con atraso de cada una, con cuántos lleva. Ver
 * messaging/recipients.ts → groupByPhone.
 */
export function buildFailedMonthsFamilyMessage(input: {
  recipientName: string;
  groupName: string;
  limit: number;
  entries: FailedMonthEntry[];
}): string {
  const others = [...new Set(input.entries.filter((e) => !e.own).map((e) => safeInline(e.firstName, 'tu familiar')))];
  const hasOwn = input.entries.some((e) => e.own);
  const about = hasOwn
    ? others.length ? `tus pagos y los de ${joinNames(others)}` : 'tus pagos'
    : `los pagos de ${joinNames(others)}`;
  const blocks = input.entries.map((e) => [
    `*${e.own ? 'Tú' : safeInline(e.firstName, 'Tu familiar')} · ${monthName(e.period)}*`,
    e.items.map(itemLine).join('\n'),
    e.own
      ? `Llevas *${e.count} de ${input.limit}* meses con atraso este año.`
      : `Lleva *${e.count} de ${input.limit}* meses con atraso este año.`,
  ].join('\n'));
  return [
    title('Meses con atraso'),
    `Grupo: ${safeInline(input.groupName)}`,
    `Hola, ${safeInline(input.recipientName, 'socio')}. Te escribimos por ${about}: ${input.entries.reduce((n, e) => n + e.items.length, 0) === 1 ? 'este pago no se completó' : 'estos pagos no se completaron'} hasta su fecha de vencimiento.`,
    ...blocks,
    `Al llegar a ${input.limit} meses con atraso, la administración revisa la suspensión de la cuenta.`,
    'Para no sumar más meses, paguen las cuotas hasta el día de vencimiento. Si ya se pagó a tiempo y es un error, responde a este mensaje con el comprobante.',
  ].join('\n\n');
}

/** A la administración: un socio llegó al límite de meses fallados. No suspende a nadie. */
export function buildFailedMonthsAdminMessage(input: {
  memberName: string;
  groupName: string;
  periods: string[];
  limit: number;
}): string {
  return [
    title('Socio para suspender'),
    `Grupo: ${safeInline(input.groupName)}`,
    `${safeInline(input.memberName, 'Un socio')} llegó a *${months(input.periods.length)} con atraso* (el límite del grupo es ${input.limit}): ${input.periods.map(monthName).join(', ')}.`,
    'SOMA no suspende a nadie por su cuenta. Revisa su caso en la pestaña Suspensión: ahí ves cada atraso, puedes hacer el cierre de sus cuotas y confirmar la suspensión.',
  ].join('\n\n');
}
