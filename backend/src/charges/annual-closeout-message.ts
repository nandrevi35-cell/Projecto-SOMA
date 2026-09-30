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
const socios = (count: number) =>
  `${count} ${count === 1 ? 'socio' : 'socios'}`;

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
      ? [`Cuotas de ahorro por devolver: ${format(group.fees)}`]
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
    ...(hasAmount(member.interestGenerated) &&
    (!member.interestBreakdown ||
      member.interestBreakdown.attributedInterest <= 0)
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
  lines.push(...interestExplanation(member));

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

function interestExplanation(member: CloseoutMember): string[] {
  const detail = member.interestBreakdown;
  // Older approved closures did not retain this evidence. Do not reconstruct
  // a historical explanation from today's rules or balances.
  if (!detail || detail.attributedInterest <= 0) return [];
  const group = detail.group;
  const policy = group.policy ?? {
    thresholdPercent: 65,
    bonusPercent: 10,
    suspensionRetentionPercent: 50,
  };
  const contributionShares = [
    ...(hasAmount(detail.feeInterest)
      ? [`${format(detail.feeInterest)} por cuotas`]
      : []),
    ...(hasAmount(detail.agasajoInterest)
      ? [`${format(detail.agasajoInterest)} por agasajo`]
      : []),
  ];
  const lines = [
    '',
    '*Así se calcula tu interés*',
    `Por tus aportes: ${contributionShares.join(' + ')} = ${format(detail.attributedInterest)}.`,
    detail.reachesThreshold
      ? `Cumpliste el ${policy.thresholdPercent} %: tus préstamos generaron ${format(detail.ownInterest)} de interés; necesitabas ${format(detail.personalThreshold)}.`
      : `No alcanzaste el ${policy.thresholdPercent} %: tus préstamos generaron ${format(detail.ownInterest)} de interés; necesitabas ${format(detail.personalThreshold)}.`,
  ];

  if (detail.calculationMode === 'standard') {
    if (detail.reachesThreshold && hasAmount(detail.thresholdExtra)) {
      lines.push(
        `Extra por cumplir: +${format(detail.thresholdExtra)}. ${socios(group.nonQualifierCount)} ${group.nonQualifierCount === 1 ? 'no cumplió' : 'no cumplieron'}; ${format(group.thresholdPool)} se repartieron entre ${socios(group.qualifierCount)} ${group.qualifierCount === 1 ? 'que sí cumplió' : 'que sí cumplieron'}.`,
      );
    } else if (!detail.reachesThreshold) {
      lines.push(
        `Tu interés por esta regla: ${format(detail.ownInterest)} generado por tus préstamos${hasAmount(detail.bonus) ? ` + ${format(detail.bonus)} de bonificación (${policy.bonusPercent} % del promedio del fondo)` : ''}.`,
      );
    }
  } else if (detail.calculationMode === 'proportional-fallback') {
    lines.push(
      group.qualifierCount === 0
        ? `Ningún socio cumplió el ${policy.thresholdPercent} %; el interés se repartió según los aportes.`
        : 'El fondo no alcanzaba para pagar las bonificaciones; el interés se repartió según los aportes.',
    );
  }

  if (hasAmount(member.suspensionWithheld)) {
    lines.push(
      `Ajuste por suspensión: −${format(member.suspensionWithheld!)} (${policy.suspensionRetentionPercent} % del interés asignado antes de este ajuste).`,
    );
  }
  if (hasAmount(member.suspensionRedistribution)) {
    lines.push(
      `Extra de intereses retenidos a suspendidos: +${format(member.suspensionRedistribution!)}. A ${socios(group.suspendedCount)} ${group.suspendedCount === 1 ? 'suspendido se le retuvo' : 'suspendidos se les retuvieron'} ${format(group.suspensionPool)}, repartidos entre ${socios(group.suspensionRecipientCount)} ${group.suspensionRecipientCount === 1 ? 'activo que cumplió' : 'activos que cumplieron'}.`,
    );
  }

  const base =
    detail.calculationMode === 'standard' && !detail.reachesThreshold
      ? [
          format(detail.ownInterest),
          ...(hasAmount(detail.bonus) ? [`+ ${format(detail.bonus)}`] : []),
        ]
      : [format(detail.attributedInterest)];
  if (hasAmount(detail.thresholdExtra))
    base.push(`+ ${format(detail.thresholdExtra)}`);
  if (hasAmount(member.suspensionWithheld))
    base.push(`− ${format(member.suspensionWithheld!)}`);
  if (hasAmount(member.suspensionRedistribution))
    base.push(`+ ${format(member.suspensionRedistribution!)}`);
  lines.push(
    `*Tu interés: ${base.join(' ')} = ${format(member.interestRefund)}*`,
  );
  return lines;
}
