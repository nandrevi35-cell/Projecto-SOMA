import { toCents } from '../common/money';
import { ecDate, money, safeInline, title, noticeGreeting, type NoticeReader } from '../messaging/message-catalog';
import { CloseoutMember, closeoutEntitlementCents } from './annual-closeout-calculator';

type PayoutMessage = NoticeReader & {
  groupName: string;
  year: number;
  member: CloseoutMember;
  groupMembers: CloseoutMember[];
  amount: number;
  feeAmount: number;
  interestAmount: number;
  agasajoAmount: number;
  extraAmount?: number;
  rewardAmount?: number;
  recoveryAmount?: number;
  paidTotal: number;
  paidAt: Date;
  reference: string;
  isDraft?: boolean;
};

// Mismo formato de dinero que el resto de WhatsApp ($4,800.50). Antes este mensaje usaba
// "$4.800,50" y el socio veía dos formatos distintos según el aviso.
const format = money;
const hasAmount = (amount?: number) => Math.abs(amount || 0) >= 0.005;
const socios = (count: number) =>
  `${count} ${count === 1 ? 'socio' : 'socios'}`;

/** "Apellido - Nombres" (como lo guarda el cierre) -> nombres de pila. */
export const closeoutFirstNames = (fullName: string): string =>
  fullName.split(' - ')[1]?.trim() || fullName;

export function buildAnnualCloseoutMessage(input: PayoutMessage): string {
  const member = input.member;
  const entitlement = closeoutEntitlementCents(member) / 100;
  const capital = member.capital;
  // Lo que se perdió de la cuota o el agasajo en un préstamo o actividad que no volvió y que el
  // Fondo SOMA no cubrió (docs/ahorro-extra.md §2.7).
  const lostOf = (bucket: 'fee' | 'agasajo' | 'extra') =>
    capital ? Math.max(0, (toCents(capital.buckets[bucket].lost) - toCents(capital.buckets[bucket].covered)) / 100) : 0;
  const remaining = Math.max(0, (toCents(entitlement) - toCents(input.paidTotal)) / 100);
  const lostNote = (bucket: 'fee' | 'agasajo' | 'extra') =>
    hasAmount(lostOf(bucket)) ? ` (menos ${format(lostOf(bucket))} de un préstamo o actividad que no se pagó)` : '';
  const lines: string[] = [
    title(`Cierre anual ${input.year}`),
    `Grupo: ${safeInline(input.groupName)}`,
    '',
    noticeGreeting({ ...input, firstName: closeoutFirstNames(member.fullName) }),
    ...(input.isDraft ? ['Vista previa: los montos pueden cambiar hasta que el cierre se apruebe.'] : []),
    '',
    `*Te corresponden ${format(entitlement)} en total:*`,
    `• Tus cuotas mensuales ahorradas: ${format(member.feeRefund)}${lostNote('fee')}`,
    ...(hasAmount(member.agasajoRefund)
      ? [`• Agasajo que se te devuelve: ${format(member.agasajoRefund)}${lostNote('agasajo')}`]
      : []),
    ...(hasAmount(member.extraRefund)
      ? [`• Tu ahorro extra con lo que ganó: ${format(member.extraRefund!)}${lostNote('extra')}`]
      : []),
    ...(hasAmount(member.interestRefund)
      ? [`• Tu parte de los intereses del grupo: ${format(member.interestRefund)}`]
      : []),
    ...(hasAmount(member.rewardAmount)
      ? [`• 🏆 Premio por buen desempeño: ${format(member.rewardAmount!)}`]
      : []),
    ...(hasAmount(member.recoveryAmount)
      ? [`• Cobrado después del cierre de un préstamo que había quedado pendiente: ${format(member.recoveryAmount!)}`]
      : []),
  ];
  if (capital && hasAmount(capital.rewardContribution)) {
    lines.push(
      `De lo que ganó tu dinero, aportaste ${format(capital.rewardContribution)} al fondo de premios del grupo (todos aportan el mismo porcentaje).`,
    );
  }

  if (!input.isDraft) {
    const components = [
      ...(hasAmount(input.feeAmount) ? [`cuotas ${format(input.feeAmount)}`] : []),
      ...(hasAmount(input.interestAmount) ? [`intereses ${format(input.interestAmount)}`] : []),
      ...(hasAmount(input.agasajoAmount) ? [`agasajo ${format(input.agasajoAmount)}`] : []),
      ...(hasAmount(input.extraAmount) ? [`ahorro extra ${format(input.extraAmount!)}`] : []),
      ...(hasAmount(input.rewardAmount) ? [`premio ${format(input.rewardAmount!)}`] : []),
      ...(hasAmount(input.recoveryAmount) ? [`cobrado después ${format(input.recoveryAmount!)}`] : []),
    ];
    lines.push(
      '',
      `*Te transferimos ${format(input.amount)}* el ${ecDate(input.paidAt)} (referencia ${safeInline(input.reference)}). Comprobante adjunto.`,
      ...(components.length > 1 ? [`Incluye: ${components.join(' · ')}.`] : []),
      hasAmount(remaining)
        ? `Hasta hoy recibiste ${format(input.paidTotal)}; *falta entregarte ${format(remaining)}*.`
        : '✅ Con esto recibiste todo lo que te corresponde.',
    );
  }

  if (hasAmount(member.outstandingDebt)) {
    lines.push(
      '',
      `*Además, debes al grupo ${format(member.outstandingDebt!)}.*`,
      'Esa deuda es aparte: no se descontó de lo que te corresponde.',
    );
  }
  lines.push(...interestExplanation(member));

  const finesRegistered = member.finesRegistered || 0;
  const finesPaid = member.finesPaid || 0;
  const activity = [
    ...((member.loanCount || 0) > 0
      ? [
          `Préstamos que recibiste: ${member.loanCount}, por ${format(member.loanCapitalDisbursed || 0)} en total`,
        ]
      : []),
    ...(hasAmount(member.interestGenerated) &&
    (!member.interestBreakdown ||
      member.interestBreakdown.attributedInterest <= 0)
      ? [`Intereses que pagaste por tus préstamos: ${format(member.interestGenerated!)}`]
      : []),
    ...(hasAmount(finesPaid) ? [`Multas pagadas: ${format(finesPaid)}`] : []),
    ...(finesRegistered - finesPaid >= 0.005
      ? [`Multas sin pagar: ${format(finesRegistered - finesPaid)}`]
      : []),
  ];
  if (activity.length) lines.push('', '*Tu año en el grupo*', ...activity);

  const group = input.groupMembers.reduce(
    (total, item) => ({
      fees: total.fees + toCents(item.feeRefund),
      interest: total.interest + toCents(item.interestRefund),
      loans: total.loans + toCents(item.loanCapitalDisbursed || 0),
      loanCount: total.loanCount + (item.loanCount || 0),
    }),
    { fees: 0, interest: 0, loans: 0, loanCount: 0 },
  );
  const groupParts = [
    ...(hasAmount(group.fees / 100) ? [`se devuelven ${format(group.fees / 100)} de cuotas`] : []),
    ...(hasAmount(group.interest / 100) ? [`se reparten ${format(group.interest / 100)} de intereses`] : []),
  ];
  lines.push(
    '',
    '*El grupo este año*',
    `Somos ${socios(input.groupMembers.length)}` +
      (groupParts.length ? `: ${groupParts.join(' y ')}.` : '.'),
    ...(group.loanCount > 0
      ? [`${group.loanCount === 1 ? 'Se dio 1 préstamo' : `Se dieron ${group.loanCount} préstamos`} por ${format(group.loans / 100)}.`]
      : []),
  );
  return lines.join('\n');
}

/**
 * La misma explicación del interés que lleva el WhatsApp del cierre, en líneas de texto plano
 * (sin el formato de WhatsApp): la muestra el panel del socio, así ambos dicen exactamente lo mismo.
 */
export function closeoutInterestLines(member: CloseoutMember): string[] {
  return interestExplanation(member)
    .map((line) => line.replace(/\*/g, '').replace(/^•\s*/, '').trim())
    .filter(Boolean);
}

/**
 * Explica, sin jerga, por qué el socio recibe ese interés. Antes hablaba de "regla del
 * 65 %", "redistribución del interés no asignado" y "promedio del fondo" sin decir qué
 * significaba cada cosa.
 */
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
  const lines = [
    '',
    `*¿De dónde salen tus ${format(member.interestRefund)} de interés?*`,
    ...(member.capital
      ? [
          'Tus cuotas y tu agasajo se prestaron a socios y se invirtieron en actividades del grupo.',
          `• Lo que ganaron, ya sin tu aporte al fondo de premios: ${format(detail.attributedInterest)}.`,
        ]
      : [
          'Los intereses que se pagan por los préstamos se reparten entre los socios.',
          `• Por lo que ahorraste te tocaban ${format(detail.attributedInterest)}.`,
        ]),
  ];

  if (detail.calculationMode === 'standard') {
    const rule = `tus propios préstamos debían generar al menos ${format(detail.personalThreshold)} de interés (el ${policy.thresholdPercent} % de ${format(detail.attributedInterest)})`;
    if (detail.reachesThreshold) {
      lines.push(
        `• Para recibir esa parte completa, ${rule}. Generaron ${format(detail.ownInterest)}, así que cumpliste ✅`,
      );
      if (hasAmount(detail.thresholdExtra)) {
        lines.push(
          `• +${format(detail.thresholdExtra)} extra: lo que no recibieron los socios que no llegaron a ese mínimo se repartió entre quienes sí llegaron.`,
        );
      }
    } else {
      lines.push(
        `• Para recibir esa parte completa, ${rule}. Generaron ${format(detail.ownInterest)}, menos de lo necesario.`,
        `• Por eso recibes el interés que generaron tus préstamos (${format(detail.ownInterest)})` +
          (hasAmount(detail.bonus)
            ? ` más una bonificación de ${format(detail.bonus)} (el ${policy.bonusPercent} % de lo que en promedio le toca a cada socio).`
            : '.'),
      );
    }
  } else if (detail.calculationMode === 'proportional-fallback') {
    const byWhat = member.capital ? 'según lo que ganó el dinero de cada uno' : 'según lo que ahorró cada uno';
    lines.push(
      detail.group.qualifierCount === 0
        ? `• Este año ningún socio llegó al mínimo del ${policy.thresholdPercent} %, así que el interés se repartió ${byWhat}.`
        : `• Este año el fondo no alcanzaba para las bonificaciones, así que el interés se repartió ${byWhat}.`,
    );
  }

  if (hasAmount(member.suspensionWithheld)) {
    lines.push(
      `• −${format(member.suspensionWithheld!)}: como tu cuenta está suspendida, se retiene el ${policy.suspensionRetentionPercent} % de tu interés.`,
    );
  }
  if (hasAmount(member.suspensionRedistribution)) {
    lines.push(
      `• +${format(member.suspensionRedistribution!)} extra: parte del interés retenido a socios suspendidos, repartido entre los socios activos que cumplieron.`,
    );
  }
  lines.push(`*Total de interés para ti: ${format(member.interestRefund)}*`);
  return lines;
}

/** Aviso al socio cuando la administración revierte una entrega del cierre anual. */
export function buildAnnualCloseoutCorrectionMessage(input: NoticeReader & {
  fullName: string;
  groupName: string;
  year: number;
  amount: number;
  reference: string;
  reason: string;
}): string {
  return [
    title(`Corrección del cierre anual ${input.year}`),
    `Grupo: ${safeInline(input.groupName)}`,
    noticeGreeting({ ...input, firstName: closeoutFirstNames(input.fullName) }),
    `La entrega de *${format(input.amount)}* (referencia ${safeInline(input.reference)}) fue anulada por la administración, así que ya no cuenta como dinero que recibiste.`,
    `Motivo: ${safeInline(input.reason, 'No especificado')}.`,
    'La administración te confirmará cuánto falta entregarte.',
  ].join('\n\n');
}
