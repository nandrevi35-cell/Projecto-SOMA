import { money, safeInline, title } from '../messaging/message-catalog';

export interface PersonalReminderInput {
  ownerName: string;
  monthly: boolean;
  receivables: Array<{
    borrowerName: string;
    description: string;
    amount: number;
  }>;
  /** `planned`: un gasto planificado (se dice "planificado para" en vez de "vence"). */
  payables: Array<{ description: string; amount: number; dueDate: string; planned?: boolean }>;
}

export function buildPersonalReminderMessage(
  input: PersonalReminderInput,
): string {
  const blocks = [
    title('Gestión personal'),
    `Hola, ${safeInline(input.ownerName, 'socio')}.`,
  ];
  if (input.receivables.length) {
    const total = input.receivables.reduce((sum, item) => sum + item.amount, 0);
    blocks.push(
      [
        '*Por cobrar*',
        ...input.receivables.map(
          (item) =>
            `• ${safeInline(item.borrowerName, 'Persona registrada')} · ${safeInline(item.description)}: ${money(item.amount)}`,
        ),
        `*Total por cobrar: ${money(total)}*`,
      ].join('\n'),
    );
  }
  if (input.payables.length) {
    const total = input.payables.reduce((sum, item) => sum + item.amount, 0);
    blocks.push(
      [
        input.monthly ? '*Por pagar este mes*' : '*Pagos para revisar hoy*',
        ...input.payables.map(
          (item) =>
            `• ${safeInline(item.description)}: ${money(item.amount)} · ${item.planned ? 'planificado para el' : 'vence'} ${safeInline(item.dueDate)}`,
        ),
        `*Total de pagos incluidos: ${money(total)}*`,
      ].join('\n'),
    );
    if (input.monthly)
      blocks.push(
        'Se muestra el próximo vencimiento pendiente de cada obligación; no incluye repeticiones futuras.',
      );
  }
  blocks.push(
    'Estos son recordatorios de tu gestión personal, no cobros del grupo. Revisa SOMA para registrar abonos o confirmar pagos realizados.',
  );
  return blocks.join('\n\n');
}
