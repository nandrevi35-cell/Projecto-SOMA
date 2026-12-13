import { toCents } from '../common/money';
import type { CloseoutInterestBreakdown } from './annual-closeout-interest';

export interface CloseoutMember {
  userId: string;
  fullName: string;
  status: string;
  feeRefund: number;
  /** Ahorro de cuota ya usado para pagar egresos no oficiales (ya descontado de feeRefund). */
  savingsUsed?: number;
  interestRefund: number;
  interestBeforeSuspension?: number;
  suspensionWithheld?: number;
  suspensionRedistribution?: number;
  agasajoRefund: number;
  agasajoEligible?: number;
  interestGenerated?: number;
  interestBreakdown?: CloseoutInterestBreakdown;
  loanCount?: number;
  loanCapitalDisbursed?: number;
  finesRegistered?: number;
  finesPaid?: number;
  outstandingDebt?: number;
  // Grupos 2027+ (docs/ahorro-extra.md §2.6): ahorro extra completo, premio por desempeño y lo que
  // se cobró después de aprobar de un préstamo o actividad que había quedado afuera.
  extraRefund?: number;
  rewardAmount?: number;
  recoveryAmount?: number;
  capital?: MemberCapitalDetail;
}

/** Recibo por bolsa de un socio 2027+, en dólares. */
export interface MemberCapitalDetail {
  buckets: Record<'fee' | 'agasajo' | 'extra', {
    contributed: number;
    earned: number;
    rewardContribution: number;
    lost: number;
    covered: number;
  }>;
  rewardContribution: number;
  interestPaid: number;
  rewardReason?: string | null;
}

export interface PaidComponents {
  fee: number;
  interest: number;
  agasajo: number;
  extra?: number;
  reward?: number;
  recovery?: number;
}

/** Orden en que una entrega cubre lo que le toca al socio. */
const COMPONENTS = [
  ['fee', 'feeRefund'],
  ['interest', 'interestRefund'],
  ['agasajo', 'agasajoRefund'],
  ['extra', 'extraRefund'],
  ['reward', 'rewardAmount'],
  ['recovery', 'recoveryAmount'],
] as const;

export function closeoutEntitlementCents(member: CloseoutMember): number {
  return COMPONENTS.reduce((sum, [, field]) => sum + cents(member[field] ?? 0), 0);
}

const cents = (value: number) => toCents(value);
const money = (value: number) => value / 100;

export function closeoutBalance(member: CloseoutMember, paid: number) {
  const entitlement = closeoutEntitlementCents(member);
  const paidCents = cents(paid);
  return {
    ...member,
    entitlement: money(entitlement),
    paid: money(paidCents),
    remaining: money(Math.max(0, entitlement - paidCents)),
    overpaid: money(Math.max(0, paidCents - entitlement)),
    paymentStatus:
      entitlement === 0
        ? 'none'
        : paidCents === 0
          ? 'pending'
          : paidCents >= entitlement
            ? 'paid'
            : 'partial',
  };
}

export function splitCloseoutPayment(
  member: CloseoutMember,
  alreadyPaid: PaidComponents,
  amount: number,
): Required<PaidComponents> {
  let left = cents(amount);
  const out = { fee: 0, interest: 0, agasajo: 0, extra: 0, reward: 0, recovery: 0 };
  for (const [key, field] of COMPONENTS) {
    const part = Math.min(
      left,
      Math.max(0, cents(member[field] ?? 0) - cents(alreadyPaid[key] ?? 0)),
    );
    out[key] = money(part);
    left -= part;
  }
  if (left !== 0)
    throw new Error('El pago supera el saldo pendiente del socio');
  return out;
}
