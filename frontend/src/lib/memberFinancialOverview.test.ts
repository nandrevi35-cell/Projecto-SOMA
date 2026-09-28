import { describe, expect, it } from 'vitest';
import { memberFinancialOverview } from './memberFinancialOverview';
import type { MemberReportData } from './memberReport';

const report: MemberReportData = {
  charges: [], payments: [], transfers: [],
  loans: [
    { id: 'a', amount: '200', original_amount: '300', interest_rate: '5', term_months: 3, status: 'active', effective_status: 'active', created_at: '2026-01-01', notes: null },
    { id: 'b', amount: '100', original_amount: '100', interest_rate: '5', term_months: 2, status: 'paid', effective_status: 'paid', created_at: '2026-02-01', notes: null },
    { id: 'c', amount: '500', original_amount: '500', interest_rate: '5', term_months: 5, status: 'pending', effective_status: 'pending', created_at: '2026-03-01', notes: null },
    { id: 'd', amount: '400', original_amount: '400', interest_rate: '5', term_months: 4, status: 'rejected', effective_status: 'rejected', created_at: '2026-04-01', notes: null },
  ],
};

const distribution = {
  current: { distribution: [{ userId: 'member', interestGenerated: 24.5, interestPending: 8.5, payout: 12.34 }] },
  future: { distribution: [{ userId: 'member', interestGenerated: 24.5, interestPending: 8.5, payout: 17.89 }] },
};

describe('member financial overview', () => {
  it('separates granted principal, loan interest and the annual distribution', () => {
    expect(memberFinancialOverview(report, 'member', distribution, null)).toEqual({
      principal: 400,
      loanCount: 2,
      interestCollected: 24.5,
      interestPending: 8.5,
      interestOnCollected: 12.34,
      interestProjected: 17.89,
      interestApproved: null,
      interestReceived: null,
      interestToReceive: null,
    });
  });

  it('uses the frozen closeout and excludes reversed deliveries', () => {
    const result = memberFinancialOverview(report, 'member', distribution, {
      status: 'frozen',
      members: [{ userId: 'member', interestRefund: 15.25 }],
      payouts: [
        { userId: 'member', interestAmount: 6.1, reversedAt: null },
        { userId: 'member', interestAmount: 3, reversedAt: '2026-12-30' },
        { userId: 'other', interestAmount: 2, reversedAt: null },
      ],
    });
    expect(result.interestApproved).toBe(15.25);
    expect(result.interestReceived).toBe(6.1);
    expect(result.interestToReceive).toBe(9.15);
  });
});
