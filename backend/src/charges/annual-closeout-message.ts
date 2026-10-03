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
    (Math.round(member.feeRefund * 100) +
      Math.round(member.interestRefund * 100) +
      Math.round(member.agasajoRefund * 100)) /
    100;
  const remaining = Math.max(
    0,
    Math.round((entitlement - input.paidTotal) * 100) / 100,
  );
  const lines = [
    `*Cierre anual ${input.year}*`,
    input.groupName,
    '',
    `Hola, ${firstNames}.`,
    ...(input.isDraft ? ['Vista previa: saldos sujetos a aprobación.'] : []),
    '',
    `*Tu devolución total: ${format(entitlement)}*`,
    `• Cuotas de ahorro a devolver: ${format(member.feeRefund)}`,
    ...(hasAmount(member.interestRefund)
      ? [`• Interés del reparto: ${format(member.interestRefund)}`]
      : []),
    ...(hasAmount(member.agasajoRefund)
      ? [`• Agasajo a devolver: ${format(member.agasajoRefund)}`]
      : []),
  ];

  if (!input.isDraft) {
    const date = new Intl.DateTimeFormat('es-EC', {
      timeZone: 'America/Guayaquil',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(input.paidAt);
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
      `*Transferencia realizada: ${format(input.amount)}*`,
      `${date} · Referencia: ${input.reference}`,
      ...(components.length ? [`Incluye: ${components.join(' · ')}`] : []),
      ...(input.paidTotal - input.amount > 0.005
        ? [`Total entregado hasta hoy: ${format(input.paidTotal)}`]
        : []),
      hasAmount(remaining)
        ? `Pendiente por entregar: ${format(remaining)}`
        : 'Tu devolución quedó pagada en su totalidad.',
      'Comprobante adjunto.',
    );
  }

  if (hasAmount(member.outstandingDebt)) {
    lines.push(
      '',
      `*Deuda pendiente con el grupo: ${format(member.outstandingDebt!)}*`,
      'Esta deuda se mantiene por separado; no se descuenta automáticamente de tu devolución.',
    );
  }
  lines.push(...interestExplanation(member));

  const finesRegistered = member.finesRegistered || 0;
  const finesPaid = member.finesPaid || 0;
  const activity = [
    ...((member.loanCount || 0) > 0
      ? [
          `Préstamos recibidos: ${member.loanCount} por ${format(member.loanCapitalDisbursed || 0)}`,
        ]
      : []),
    ...(hasAmount(member.interestGenerated) &&
    (!member.interestBreakdown ||
      member.interestBreakdown.attributedInterest <= 0)
      ? [`Intereses de tus préstamos: ${format(member.interestGenerated!)}`]
      : []),
    ...(hasAmount(finesPaid) ? [`Multas pagadas: ${format(finesPaid)}`] : []),
    ...(finesRegistered - finesPaid >= 0.005
      ? [`Multas pendientes: ${format(finesRegistered - finesPaid)}`]
      : []),
  ];
  if (activity.length) lines.push('', '*Tu actividad del año*', ...activity);

  const group = input.groupMembers.reduce(
    (total, item) => ({
      fees: total.fees + Math.round(item.feeRefund * 100),
      interest: total.interest + Math.round(item.interestRefund * 100),
      loans: total.loans + Math.round((item.loanCapitalDisbursed || 0) * 100),
      loanCount: total.loanCount + (item.loanCount || 0),
    }),
    { fees: 0, interest: 0, loans: 0, loanCount: 0 },
  );
  lines.push(
    '',
    '*Resumen del grupo*',
    [
      socios(input.groupMembers.length),
      ...(hasAmount(group.fees / 100)
        ? [`cuotas a devolver ${format(group.fees / 100)}`]
        : []),
      ...(hasAmount(group.interest / 100)
        ? [`interés a repartir ${format(group.interest / 100)}`]
        : []),
    ].join(' · '),
    ...(group.loanCount > 0
      ? [
          `Préstamos otorgados: ${group.loanCount} por ${format(group.loans / 100)}`,
        ]
      : []),
  );
  return lines.join('\n');
}

function interestExplanation(member: CloseoutMember): string[] {
  const detail = member.interestBreakdown;
  // Older approved closures did not retain this evidence. Do not reconstruct
  // a historical explanation from today's rules or balances.
  if (!detail || detail.attributedInterest <= 0) return [];
  const policy = detail.group.policy ?? {
    thresholdPercent: 65,
    bonusPercent: 10,
    suspensionRetentionPercent: 50,
  };
  const contributionShares = [
    ...(hasAmount(detail.feeInterest)
      ? [`cuotas ${format(detail.feeInterest)}`]
      : []),
    ...(hasAmount(detail.agasajoInterest)
      ? [`agasajo ${format(detail.agasajoInterest)}`]
      : []),
  ];
  const lines = [
    '',
    '*Cómo se obtuvo tu interés*',
    `Interés inicial por tus aportes: ${format(detail.attributedInterest)} (${contributionShares.join(' + ')}).`,
  ];

  if (detail.calculationMode === 'standard') {
    lines.push(
      `Regla del ${policy.thresholdPercent} %: tus préstamos generaron ${format(detail.ownInterest)}; tu mínimo era ${format(detail.personalThreshold)} (${policy.thresholdPercent} % de ${format(detail.attributedInterest)}).`,
    );
    if (detail.reachesThreshold) {
      lines.push('Cumpliste el mínimo y conservas el interés de tus aportes.');
      if (hasAmount(detail.thresholdExtra)) {
        lines.push(
          `• +${format(detail.thresholdExtra)} por redistribución del interés no asignado a quienes no alcanzaron el mínimo.`,
        );
      }
    } else {
      lines.push(
        'No alcanzaste el mínimo. Se te asigna el interés generado por tus préstamos' +
          (hasAmount(detail.bonus) ? ' más una bonificación:' : ':'),
        `• Base por tus préstamos: ${format(detail.ownInterest)}`,
        ...(hasAmount(detail.bonus)
          ? [
              `• +${format(detail.bonus)} de bonificación (${policy.bonusPercent} % del promedio del fondo).`,
            ]
          : []),
      );
    }
  } else if (detail.calculationMode === 'proportional-fallback') {
    lines.push(
      detail.group.qualifierCount === 0
        ? `Ningún socio alcanzó el mínimo del ${policy.thresholdPercent} %. Se aplicó el reparto proporcional a los aportes.`
        : 'El fondo no alcanzaba para pagar las bonificaciones. Se aplicó el reparto proporcional a los aportes.',
    );
  }

  if (hasAmount(member.suspensionWithheld)) {
    lines.push(
      `• −${format(member.suspensionWithheld!)} por retención de suspensión (${policy.suspensionRetentionPercent} % del interés antes de la retención).`,
    );
  }
  if (hasAmount(member.suspensionRedistribution)) {
    lines.push(
      `• +${format(member.suspensionRedistribution!)} del interés retenido a suspendidos, repartido entre socios activos que cumplieron el mínimo.`,
    );
  }
  lines.push(`*Interés final a tu favor: ${format(member.interestRefund)}*`);
  return lines;
}
