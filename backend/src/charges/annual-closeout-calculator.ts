import { toCents } from '../common/money';
import type { CloseoutInterestBreakdown } from './annual-closeout-interest';

export interface CloseoutMember {
  userId: string;
  fullName: string;
  status: string;
  feeRefund: number;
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
}

const cents = (value: number) => toCents(value);
const money = (value: number) => value / 100;

export function closeoutBalance(member: CloseoutMember, paid: number) {
  const entitlement =
    cents(member.feeRefund) +
    cents(member.interestRefund) +
    cents(member.agasajoRefund);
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
  alreadyPaid: { fee: number; interest: number; agasajo: number },
  amount: number,
) {
  let left = cents(amount);
  const fee = Math.min(
    left,
    Math.max(0, cents(member.feeRefund) - cents(alreadyPaid.fee)),
  );
  left -= fee;
  const interest = Math.min(
    left,
    Math.max(0, cents(member.interestRefund) - cents(alreadyPaid.interest)),
  );
  left -= interest;
  const agasajo = Math.min(
    left,
    Math.max(0, cents(member.agasajoRefund) - cents(alreadyPaid.agasajo)),
  );
  left -= agasajo;
  if (left !== 0)
    throw new Error('El pago supera el saldo pendiente del socio');
  return {
    fee: money(fee),
    interest: money(interest),
    agasajo: money(agasajo),
  };
}
