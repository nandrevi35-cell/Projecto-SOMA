import { toCents } from '../common/money';
import { ecDate, money, safeInline, title, noticeGreeting, readByOther, type NoticeReader } from '../messaging/message-catalog';
import { CloseoutMember, closeoutEntitlementCents } from './annual-closeout-calculator';
import { itemLines, type SavingsPaidItem } from './savings-payment-message';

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
  /** Lo descontado del fondo del cierre para pagar valores pendientes (docs/fondo-del-cierre.md).
   * `forName`: nombre de pila de otra persona del grupo cuyos valores se pagaron; null = los suyos. */
  fundDebits?: Array<{ amount: number; forName: string | null; items: SavingsPaidItem[] }>;
  /** ¿El aviso lleva el comprobante adjunto? Por defecto sí. */
  hasProof?: boolean;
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
  // Lo lee el jefe de familia o el responsable de SOMA: se habla del socio en tercera persona
  // («A Eva le corresponden…», «Sus cuotas…»), no como si el dinero fuera de quien lee.
  const other = readByOther(input);
  const name = safeInline(closeoutFirstNames(member.fullName), 'tu familiar');
  const v = (own: string, third: string) => (other ? third : own);
  const lostNote = (bucket: 'fee' | 'agasajo' | 'extra') =>
    hasAmount(lostOf(bucket)) ? ` (menos ${format(lostOf(bucket))} de un préstamo o actividad que no se pagó)` : '';
  const lines: string[] = [
    title(`Cierre anual ${input.year}`),
    `Grupo: ${safeInline(input.groupName)}`,
    '',
    noticeGreeting({ ...input, firstName: closeoutFirstNames(member.fullName) }),
    ...(input.isDraft ? ['Vista previa: los montos pueden cambiar hasta que el cierre se apruebe.'] : []),
    '',
    v(`*Te corresponden ${format(entitlement)} en total:*`, `*A ${name} le corresponden ${format(entitlement)} en total:*`),
    `• ${v('Tus', 'Sus')} cuotas mensuales ahorradas: ${format(member.feeRefund)}${lostNote('fee')}`,
    ...(hasAmount(member.agasajoRefund)
      ? [`• Agasajo que se ${v('te', 'le')} devuelve: ${format(member.agasajoRefund)}${lostNote('agasajo')}`]
      : []),
    ...(hasAmount(member.extraRefund)
      ? [`• ${v('Tu', 'Su')} ahorro extra con lo que ganó: ${format(member.extraRefund!)}${lostNote('extra')}`]
      : []),
    ...(hasAmount(member.interestRefund)
      ? [`• ${v('Tu', 'Su')} parte de los intereses del grupo: ${format(member.interestRefund)}`]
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
      `De lo que ganó ${v('tu', 'su')} dinero, ${v('aportaste', 'aportó')} ${format(capital.rewardContribution)} al fondo de premios del grupo (todos aportan el mismo porcentaje).`,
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
    const debits = (input.fundDebits || []).filter((debit) => hasAmount(debit.amount));
    const debited = debits.reduce((sum, debit) => sum + toCents(debit.amount), 0) / 100;
    if (debits.length) {
      const own = debits.filter((debit) => !debit.forName);
      const others = debits.filter((debit) => debit.forName);
      lines.push('', v(`*De lo que te corresponde se pagaron ${format(debited)} en valores pendientes:*`,
        `*De lo que le corresponde se pagaron ${format(debited)} en valores pendientes:*`));
      if (own.length) lines.push(...itemLines(own.flatMap((debit) => debit.items)));
      for (const debit of others) {
        lines.push(`De ${safeInline(debit.forName, 'otro socio')}:`, ...itemLines(debit.items));
      }
    }
    const ref = input.reference?.trim() ? ` (referencia ${safeInline(input.reference)})` : '';
    const delivered = Math.max(0, (toCents(input.paidTotal) - toCents(debited)) / 100);
    lines.push(
      '',
      `*${v('Te transferimos', 'Transferimos')} ${format(input.amount)}* el ${ecDate(input.paidAt)}${ref}.${input.hasProof === false ? '' : ' Comprobante adjunto.'}`,
      ...(components.length > 1 ? [`Incluye: ${components.join(' · ')}.`] : []),
      hasAmount(remaining)
        ? debits.length
          ? v(`Hasta hoy recibiste ${format(delivered)} y se pagaron ${format(debited)} con tu fondo; *falta entregarte ${format(remaining)}*.`,
            `Hasta hoy ${name} recibió ${format(delivered)} y se pagaron ${format(debited)} con su fondo; *falta entregarle ${format(remaining)}*.`)
          : v(`Hasta hoy recibiste ${format(input.paidTotal)}; *falta entregarte ${format(remaining)}*.`,
            `Hasta hoy ${name} recibió ${format(input.paidTotal)}; *falta entregarle ${format(remaining)}*.`)
        : v('✅ Con esto recibiste todo lo que te corresponde.', `✅ Con esto ${name} recibió todo lo que le corresponde.`),
    );
  }

  if (hasAmount(member.outstandingDebt)) {
    lines.push(
      '',
      v(`*Además, debes al grupo ${format(member.outstandingDebt!)}.*`, `*Además, ${name} debe al grupo ${format(member.outstandingDebt!)}.*`),
      `Esa deuda es aparte: no se descontó de lo que ${v('te', 'le')} corresponde.`,
    );
  }
  lines.push(...interestExplanation(member, other ? name : null));

  const finesRegistered = member.finesRegistered || 0;
  const finesPaid = member.finesPaid || 0;
  const activity = [
    ...((member.loanCount || 0) > 0
      ? [
          member.loanCount === 1
            ? `${v('Recibiste', 'Recibió')} 1 préstamo por ${format(member.loanCapitalDisbursed || 0)}`
            : `${v('Recibiste', 'Recibió')} ${member.loanCount} préstamos por ${format(member.loanCapitalDisbursed || 0)} en total`,
        ]
      : []),
    ...(hasAmount(member.interestGenerated) &&
    (!member.interestBreakdown ||
      member.interestBreakdown.attributedInterest <= 0)
      ? [`Intereses que ${v('pagaste', 'pagó')} por ${member.loanCount === 1 ? v('tu préstamo', 'su préstamo') : v('tus préstamos', 'sus préstamos')}: ${format(member.interestGenerated!)}`]
      : []),
    ...(hasAmount(finesPaid) ? [`Multas pagadas: ${format(finesPaid)}`] : []),
    ...(finesRegistered - finesPaid >= 0.005
      ? [`Multas sin pagar: ${format(finesRegistered - finesPaid)}`]
      : []),
  ];
  if (activity.length) lines.push('', v('*Tu año en el grupo*', `*El año de ${name} en el grupo*`), ...activity);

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
function interestExplanation(member: CloseoutMember, otherName: string | null = null): string[] {
  const detail = member.interestBreakdown;
  // Older approved closures did not retain this evidence. Do not reconstruct
  // a historical explanation from today's rules or balances.
  if (!detail || detail.attributedInterest <= 0) return [];
  const policy = detail.group.policy ?? {
    thresholdPercent: 65,
    bonusPercent: 10,
    suspensionRetentionPercent: 50,
  };
  // Con `otherName` lo lee el jefe de familia o el responsable de SOMA: tercera persona.
  const other = otherName !== null;
  const v = (own: string, third: string) => (other ? third : own);
  const lines = [
    '',
    v(`*¿De dónde salen tus ${format(member.interestRefund)} de interés?*`, `*¿De dónde salen los ${format(member.interestRefund)} de interés de ${otherName}?*`),
    ...(member.capital
      ? [
          `${v('Tus', 'Sus')} cuotas y ${v('tu', 'su')} agasajo se prestaron a socios y se invirtieron en actividades del grupo.`,
          `• Lo que ganaron, ya sin ${v('tu', 'su')} aporte al fondo de premios: ${format(detail.attributedInterest)}.`,
        ]
      : [
          'Los intereses que se pagan por los préstamos se reparten entre los socios.',
          `• Por lo que ${v('ahorraste te tocaban', 'ahorró le tocaban')} ${format(detail.attributedInterest)}.`,
        ]),
  ];

  if (detail.calculationMode === 'standard') {
    // Un préstamo, varios o ninguno: la regla se dice en singular, plural o «no tuvo».
    const loans = member.loanCount;
    const minimum = `al menos ${format(detail.personalThreshold)} de interés (el ${policy.thresholdPercent} % de ${format(detail.attributedInterest)})`;
    const rule = loans === 1
      ? `${v('tu', 'su')} préstamo debía generar ${minimum}`
      : `${v('tus', 'sus')} propios préstamos debían generar ${minimum}`;
    const generated = loans === 1 ? 'Generó' : 'Generaron';
    if (detail.reachesThreshold) {
      lines.push(
        `• Para recibir esa parte completa, ${rule}. ${generated} ${format(detail.ownInterest)}, así que ${v('cumpliste', 'cumplió')} ✅`,
      );
      if (hasAmount(detail.thresholdExtra)) {
        lines.push(
          `• +${format(detail.thresholdExtra)} extra: lo que no recibieron los socios que no llegaron a ese mínimo se repartió entre quienes sí llegaron.`,
        );
      }
    } else {
      lines.push(
        loans === 0
          ? `• Para recibir esa parte completa, ${v('necesitabas', 'necesitaba')} préstamos propios que generaran ${minimum}. Este año no ${v('tuviste', 'tuvo')} préstamos.`
          : `• Para recibir esa parte completa, ${rule}. ${generated} ${format(detail.ownInterest)}, menos de lo necesario.`,
        loans === 0
          ? hasAmount(detail.bonus)
            ? `• Por eso ${v('recibes', 'recibe')} una bonificación de ${format(detail.bonus)} (el ${policy.bonusPercent} % de lo que en promedio le toca a cada socio).`
            : `• Por eso este año no ${v('recibes', 'recibe')} interés por esta parte.`
          : `• Por eso ${v('recibes', 'recibe')} el interés que ${loans === 1 ? `generó ${v('tu', 'su')} préstamo` : `generaron ${v('tus', 'sus')} préstamos`} (${format(detail.ownInterest)})` +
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
      `• −${format(member.suspensionWithheld!)}: como ${v('tu', 'su')} cuenta está suspendida, se retiene el ${policy.suspensionRetentionPercent} % de ${v('tu', 'su')} interés.`,
    );
  }
  if (hasAmount(member.suspensionRedistribution)) {
    lines.push(
      `• +${format(member.suspensionRedistribution!)} extra: parte del interés retenido a socios suspendidos, repartido entre los socios activos que cumplieron.`,
    );
  }
  lines.push(v(`*Total de interés para ti: ${format(member.interestRefund)}*`, `*Total de interés para ${otherName}: ${format(member.interestRefund)}*`));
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
    `La entrega de *${format(input.amount)}* (referencia ${safeInline(input.reference)}) fue anulada por la administración, así que ya no cuenta como dinero ${readByOther(input) ? `que recibió ${safeInline(closeoutFirstNames(input.fullName), 'tu familiar')}` : 'que recibiste'}.`,
    `Motivo: ${safeInline(input.reason, 'No especificado')}.`,
    readByOther(input)
      ? 'La administración te confirmará cuánto falta entregarle.'
      : 'La administración te confirmará cuánto falta entregarte.',
  ].join('\n\n');
}
