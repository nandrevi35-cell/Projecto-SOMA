import { CloseoutMember } from './annual-closeout-calculator';

type PayoutMessage = {
  groupName: string;
  year: number;
  member: CloseoutMember;
  groupMembers: CloseoutMember[];
  amount: number;
  feeAmount: number;
  interestAmount: number;
  agasajoAmount: number;
  paidTotal: number;
  paidAt: Date;
  reference: string;
  approvedAt?: Date;
};

const format = (amount: number) => `$${amount.toFixed(2).replace('.', ',')}`;

export function buildAnnualCloseoutMessage(input: PayoutMessage): string {
  const entitlement =
    input.member.feeRefund +
    input.member.interestRefund +
    input.member.agasajoRefund;
  const remaining = Math.max(
    0,
    Math.round((entitlement - input.paidTotal) * 100) / 100,
  );
  const group = input.groupMembers.reduce(
    (total, member) => ({
      fees: total.fees + member.feeRefund,
      interest: total.interest + member.interestRefund,
      agasajo: total.agasajo + member.agasajoRefund,
      loans: total.loans + (member.loanCapitalDisbursed || 0),
      loanCount: total.loanCount + (member.loanCount || 0),
      finesPaid: total.finesPaid + (member.finesPaid || 0),
      interestGenerated:
        total.interestGenerated + (member.interestGenerated || 0),
    }),
    {
      fees: 0,
      interest: 0,
      agasajo: 0,
      loans: 0,
      loanCount: 0,
      finesPaid: 0,
      interestGenerated: 0,
    },
  );
  const date = new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(input.paidAt);
  const cutOff = input.approvedAt
    ? new Intl.DateTimeFormat('es-EC', {
        timeZone: 'America/Guayaquil',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(input.approvedAt)
    : null;
  const loanSummaryAvailable = input.groupMembers.every(
    (member) =>
      member.loanCount !== undefined &&
      member.loanCapitalDisbursed !== undefined,
  );
  const finesSummaryAvailable = input.groupMembers.every(
    (member) => member.finesPaid !== undefined,
  );
  const interestSummaryAvailable = input.groupMembers.every(
    (member) => member.interestGenerated !== undefined,
  );
  return [
    `*Cierre anual ${input.year} · ${input.groupName}*`,
    `Socio: ${input.member.fullName}`,
    ...(cutOff ? [`Cifras del cierre aprobado el ${cutOff}.`] : []),
    '',
    '*Actividad del grupo*',
    `${input.groupMembers.length} socios incluidos en el cierre.`,
    `Cuotas a devolver: ${format(group.fees)} · Interés asignado: ${format(group.interest)} · Agasajo a devolver: ${format(group.agasajo)}.`,
    ...(interestSummaryAvailable
      ? [`Interés cobrado por préstamos: ${format(group.interestGenerated)}.`]
      : []),
    ...(loanSummaryAvailable
      ? [
          `Préstamos otorgados en ${input.year}: ${group.loanCount} por ${format(group.loans)}.`,
        ]
      : []),
    ...(finesSummaryAvailable
      ? [`Multas cobradas: ${format(group.finesPaid)}.`]
      : []),
    '',
    '*Tu resumen*',
    `Cuotas: ${format(input.member.feeRefund)} · Interés asignado: ${format(input.member.interestRefund)} · Agasajo: ${format(input.member.agasajoRefund)}.`,
    ...(loanSummaryAvailable
      ? [
          `Tus préstamos en ${input.year}: ${input.member.loanCount} por ${format(input.member.loanCapitalDisbursed!)}.`,
        ]
      : []),
    ...(input.member.interestGenerated !== undefined
      ? [
          `Interés cobrado generado por tus préstamos: ${format(input.member.interestGenerated)}.`,
        ]
      : []),
    ...(input.member.finesRegistered !== undefined &&
    input.member.finesPaid !== undefined
      ? [
          `Multas registradas: ${format(input.member.finesRegistered)} · Pagadas: ${format(input.member.finesPaid)}.`,
        ]
      : []),
    ...(input.member.outstandingDebt !== undefined
      ? [
          `Deuda pendiente al aprobar el cierre: ${format(input.member.outstandingDebt)}.`,
        ]
      : []),
    `Total a recibir: ${format(entitlement)}.`,
    '',
    '*Entrega confirmada*',
    `${date} · ${format(input.amount)} (cuotas ${format(input.feeAmount)}, interés ${format(input.interestAmount)}, agasajo ${format(input.agasajoAmount)}).`,
    `Referencia: ${input.reference}. Total recibido: ${format(input.paidTotal)}. Saldo por entregar: ${format(remaining)}.`,
    'Adjuntamos el comprobante de esta transferencia.',
  ].join('\n');
}
