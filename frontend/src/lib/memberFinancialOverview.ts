import type { MemberReportData } from './memberReport';

export interface DistributionMemberSnapshot {
  userId: string;
  interestGenerated: number;
  interestPending: number;
  payout: number;
}

export interface MemberDistributionSnapshot {
  current: { distribution: DistributionMemberSnapshot[] };
  future: { distribution: DistributionMemberSnapshot[] };
}

export interface MemberCloseoutSnapshot {
  status: 'draft' | 'frozen';
  members: { userId: string; interestRefund: number }[];
  payouts: { userId: string; interestAmount: number; reversedAt: string | null }[];
}

const cents = (value: number | string | null | undefined) => Math.round((Number(value) || 0) * 100);

export function memberFinancialOverview(
  report: MemberReportData,
  userId: string,
  distribution: MemberDistributionSnapshot | null,
  closeout: MemberCloseoutSnapshot | null,
) {
  const issuedLoans = report.loans.filter(loan =>
    !['pending', 'requested', 'rejected', 'cancelled'].includes(loan.status),
  );
  const principalCents = issuedLoans.reduce((total, loan) => total + cents(loan.original_amount ?? loan.amount), 0);
  const current = distribution?.current.distribution.find(item => item.userId === userId);
  const future = distribution?.future.distribution.find(item => item.userId === userId);
  const frozen = closeout?.status === 'frozen' ? closeout.members.find(item => item.userId === userId) : null;
  const receivedCents = frozen
    ? closeout!.payouts.filter(item => item.userId === userId && !item.reversedAt)
        .reduce((total, item) => total + cents(item.interestAmount), 0)
    : 0;

  return {
    principal: principalCents / 100,
    loanCount: issuedLoans.length,
    interestCollected: current ? cents(current.interestGenerated) / 100 : null,
    interestPending: current ? cents(current.interestPending) / 100 : null,
    interestOnCollected: current ? cents(current.payout) / 100 : null,
    interestProjected: future ? cents(future.payout) / 100 : null,
    interestApproved: frozen ? cents(frozen.interestRefund) / 100 : null,
    interestReceived: frozen ? receivedCents / 100 : null,
    interestToReceive: frozen ? Math.max(0, cents(frozen.interestRefund) - receivedCents) / 100 : null,
  };
}
