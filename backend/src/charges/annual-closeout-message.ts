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
  const lines = [
    '',
    '*De dónde sale tu interés*',
    `Fondo de interés del grupo: ${format(group.fund)}.`,
    ...(hasAmount(detail.feeContributions)
      ? [
          `Por cuotas: aportaste ${format(detail.feeContributions)} de ${format(group.feeContributions)}; te corresponden ${format(detail.feeInterest)} del fondo de cuotas de ${format(group.feeFund)}.`,
        ]
      : []),
    ...(hasAmount(detail.agasajoContributions)
      ? [
          `Por agasajo: aportaste ${format(detail.agasajoContributions)} de ${format(group.agasajoContributions)}; te corresponden ${format(detail.agasajoInterest)} del fondo de agasajo de ${format(group.agasajoFund)}.`,
        ]
      : []),
    `Interés base por tus aportes: ${format(detail.attributedInterest)}.`,
    '',
    '*Tu cumplimiento del 65 %*',
    `Mínimo requerido: ${format(detail.personalThreshold)} (65 % de ${format(detail.attributedInterest)}, redondeado al centavo superior).`,
    `Interés de tus préstamos considerado: ${format(detail.ownInterest)}.`,
    detail.reachesThreshold
      ? 'Cumpliste: el interés pagado por tus préstamos alcanzó el mínimo requerido.'
      : `No alcanzaste el mínimo; faltaron ${format(detail.personalThreshold - detail.ownInterest)}.`,
  ];

  if (detail.calculationMode === 'standard') {
    if (group.nonQualifierCount > 0 && hasAmount(group.thresholdPool)) {
      lines.push(
        '',
        '*Reparto adicional por el 65 %*',
        `Socios que no alcanzaron el mínimo: ${group.nonQualifierCount}.`,
        `Su interés base sumaba ${format(group.nonQualifierBase)}. Al aplicar sus intereses propios y bonificaciones, su asignación quedó en ${format(group.nonQualifierAward)}.`,
        `La diferencia de ${format(group.thresholdPool)} se repartió por igual entre quienes cumplieron: ${socios(group.qualifierCount)}.`,
        ...(hasAmount(detail.thresholdExtra)
          ? [`Tu adicional por cumplir: +${format(detail.thresholdExtra)}.`]
          : []),
      );
    }
    if (!detail.reachesThreshold) {
      lines.push(
        `Tu asignación: ${format(detail.ownInterest)} de interés propio + ${format(detail.bonus)} de bonificación.`,
        ...(hasAmount(detail.bonus)
          ? [
              `Bonificación: 10 % del promedio del fondo (${format(group.fund)} entre ${socios(group.memberCount)}).`,
            ]
          : []),
      );
    }
  } else if (detail.calculationMode === 'proportional-fallback') {
    lines.push(
      group.qualifierCount === 0
        ? 'Ningún socio alcanzó el 65 %; se mantuvo el reparto proporcional a los aportes.'
        : 'El fondo no alcanzaba para cubrir las bonificaciones sin reducir la base de quienes cumplieron; se mantuvo el reparto proporcional a los aportes.',
    );
  }

  if (hasAmount(member.suspensionWithheld)) {
    lines.push(
      '',
      '*Ajuste por suspensión*',
      `Interés antes del ajuste: ${format(member.interestBeforeSuspension!)}.`,
      `Retención del 50 % por suspensión: −${format(member.suspensionWithheld!)}.`,
    );
  }
  if (hasAmount(member.suspensionRedistribution)) {
    lines.push(
      '',
      '*Adicional por intereses retenidos*',
      `Socios suspendidos con retención: ${group.suspendedCount}. Se redistribuyeron ${format(group.suspensionPool)} entre quienes siguen activos y cumplieron el 65 %: ${socios(group.suspensionRecipientCount)}.`,
      `Por estar activo y cumplir, recibes: +${format(member.suspensionRedistribution!)}.`,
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
    '',
    `*Tu interés final: ${base.join(' ')} = ${format(member.interestRefund)}*`,
  );
  return lines;
}
