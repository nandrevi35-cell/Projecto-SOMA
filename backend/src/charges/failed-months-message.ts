// Textos de WhatsApp de los meses fallados (docs/meses-fallados.md). Constructores puros: los
// usa FailedMonthsService para enviar y message-previews.ts para la galería.
import { ecDate, money, safeInline, title } from '../messaging/message-catalog';
import type { FailedItem } from './failed-months';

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

/** Al socio: un mes quedó fallado, cuántos lleva y qué pasa al llegar al límite. */
export function buildFailedMonthMessage(input: {
  firstName: string;
  groupName: string;
  period: string;
  items: FailedItem[];
  count: number;
  limit: number;
}): string {
  const remaining = input.limit - input.count;
  const consequence = remaining > 0
    ? remaining === 1
      ? `Llevas *${input.count} de ${input.limit}* meses con atraso este año. *Te queda uno:* si otro mes se paga tarde, la administración revisará la suspensión de tu cuenta.`
      : `Llevas *${input.count} de ${input.limit}* meses con atraso este año. Al llegar a ${input.limit}, la administración revisa la suspensión de la cuenta.`
    : `Llevas *${input.count}* meses con atraso este año y el límite del grupo es ${input.limit}. La administración revisará la suspensión de tu cuenta y se comunicará contigo.`;
  return [
    title('Mes con atraso'),
    `Grupo: ${safeInline(input.groupName)}`,
    `Hola, ${safeInline(input.firstName, 'socio')}.`,
    `El pago de *${monthName(input.period)}* no se completó hasta su fecha de vencimiento:`,
    input.items.map(itemLine).join('\n'),
    consequence,
    'Para no sumar más meses, paga tus cuotas hasta el día de vencimiento. Si ya pagaste a tiempo y es un error, responde a este mensaje con tu comprobante.',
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
    `${safeInline(input.memberName, 'Un socio')} llegó a *${input.periods.length} meses con atraso* (el límite del grupo es ${input.limit}): ${input.periods.map(monthName).join(', ')}.`,
    'SOMA no suspende a nadie por su cuenta. Revisa su caso en la pestaña Suspensión: ahí ves cada atraso, puedes hacer el cierre de sus cuotas y confirmar la suspensión.',
  ].join('\n\n');
}
