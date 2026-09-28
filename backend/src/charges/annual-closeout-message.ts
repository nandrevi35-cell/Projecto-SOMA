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
  isDraft?: boolean;
};

const currency = new Intl.NumberFormat('es-EC', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const format = (amount: number) => currency.format(amount);
const hasAmount = (amount?: number) => Math.abs(amount || 0) >= 0.005;

export function buildAnnualCloseoutMessage(input: PayoutMessage): string {
  const member = input.member;
  const firstNames = member.fullName.split(' - ')[1]?.trim() || member.fullName;
  const entitlement =
    member.feeRefund + member.interestRefund + member.agasajoRefund;
  const remaining = Math.max(
    0,
    Math.round((entitlement - input.paidTotal) * 100) / 100,
  );
  const group = input.groupMembers.reduce(
    (total, item) => ({
      fees: total.fees + item.feeRefund,
      interest: total.interest + item.interestRefund,
      loans: total.loans + (item.loanCapitalDisbursed || 0),
      loanCount: total.loanCount + (item.loanCount || 0),
    }),
    { fees: 0, interest: 0, loans: 0, loanCount: 0 },
  );
  const date = new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(input.paidAt);
  const finesRegistered = member.finesRegistered || 0;
  const finesPaid = member.finesPaid || 0;
  const fineSummary = hasAmount(finesPaid)
    ? hasAmount(finesRegistered - finesPaid)
      ? `Multas del año: ${format(finesRegistered)} · pagadas: ${format(finesPaid)}`
      : `Multas pagadas: ${format(finesPaid)}`
    : hasAmount(finesRegistered)
      ? `Multas pendientes: ${format(finesRegistered)}`
      : null;

  const lines = [
    `Hola, ${firstNames}.`,
    '',
    `*Resumen anual ${input.year}*`,
    input.groupName,
    '',
    '*El grupo*',
    `Socios: ${input.groupMembers.length}`,
    ...(hasAmount(group.fees)
      ? [`Cuotas de ahorro acumuladas: ${format(group.fees)}`]
      : []),
    ...(hasAmount(group.interest)
      ? [`Interés distribuido: ${format(group.interest)}`]
      : []),
    ...(group.loanCount > 0
      ? [`Préstamos otorgados: ${group.loanCount} · ${format(group.loans)}`]
      : []),
    '',
    '*Tu balance*',
    ...(hasAmount(member.feeRefund)
      ? [`Cuotas de ahorro: ${format(member.feeRefund)}`]
      : []),
    ...(hasAmount(member.interestRefund)
      ? [`Interés a tu favor: ${format(member.interestRefund)}`]
      : []),
    ...(hasAmount(member.agasajoRefund)
      ? [`Agasajo: ${format(member.agasajoRefund)}`]
      : []),
    `*Total a recibir: ${format(entitlement)}*`,
  ];

  const activity = [
    ...((member.loanCount || 0) > 0
      ? [
          `Préstamos recibidos: ${member.loanCount} · ${format(member.loanCapitalDisbursed || 0)}`,
        ]
      : []),
    ...(hasAmount(member.interestGenerated)
      ? [
          `Intereses pagados por tus préstamos: ${format(member.interestGenerated!)}`,
        ]
      : []),
    ...(fineSummary ? [fineSummary] : []),
    ...(hasAmount(member.outstandingDebt)
      ? [
          `Obligaciones pendientes con el grupo: ${format(member.outstandingDebt!)}`,
        ]
      : []),
  ];
  if (activity.length) lines.push('', '*Tu actividad*', ...activity);

  if (!input.isDraft) {
    const components = [
      ...(hasAmount(input.feeAmount)
        ? [`cuotas ${format(input.feeAmount)}`]
        : []),
      ...(hasAmount(input.interestAmount)
        ? [`interés ${format(input.interestAmount)}`]
        : []),
      ...(hasAmount(input.agasajoAmount)
        ? [`agasajo ${format(input.agasajoAmount)}`]
        : []),
    ];
    lines.push(
      '',
      '*Transferencia realizada*',
      `Fecha: ${date}`,
      `Importe: ${format(input.amount)}`,
      ...(components.length
        ? [`Corresponde a: ${components.join(' · ')}`]
        : []),
      `Referencia: ${input.reference}`,
      ...(input.paidTotal - input.amount > 0.005
        ? [`Total entregado hasta hoy: ${format(input.paidTotal)}`]
        : []),
      ...(hasAmount(remaining)
        ? [`Pendiente por entregar: ${format(remaining)}`]
        : []),
      'Comprobante adjunto.',
    );
  }

  return lines.join('\n');
}
