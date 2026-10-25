import { toCents } from '../common/money';
import type { calculateInterestDistribution } from './interest-distribution-calculator';

type Scenario = ReturnType<typeof calculateInterestDistribution>;
const cents = (value: number) => toCents(value);
const sum = (values: number[]) =>
  values.reduce((total, value) => total + cents(value), 0) / 100;

// Preserve the explanation from the same scenario that supplies the payout.
// This describes an existing allocation; it never calculates another payout.
export function describeCloseoutInterest(scenario: Scenario) {
  const nonQualifiers = scenario.distribution.filter(
    (member) => !member.reachesThreshold && member.attributedInterest > 0,
  );
  const qualifiers = scenario.distribution.filter(
    (member) => member.reachesThreshold,
  );
  const group = {
    policy: scenario.policy,
    fund: scenario.totalInterest,
    feeFund: scenario.feeFund,
    agasajoFund: scenario.agasajoFund,
    feeContributions: scenario.totalFeeContributions,
    agasajoContributions: scenario.totalAgasajoContributions,
    memberCount: scenario.distribution.length,
    qualifierCount: qualifiers.length,
    nonQualifierCount: nonQualifiers.length,
    nonQualifierBase: sum(nonQualifiers.map((m) => m.attributedInterest)),
    nonQualifierAward: sum(
      nonQualifiers.map((m) => m.interestBeforeSuspension),
    ),
    thresholdPool:
      scenario.calculationMode === 'standard'
        ? sum(
            qualifiers.map(
              (m) => m.interestBeforeSuspension - m.attributedInterest,
            ),
          )
        : 0,
    suspendedCount: scenario.distribution.filter(
      (m) => m.suspensionWithheld > 0,
    ).length,
    suspensionPool: scenario.suspensionRedistributed,
    suspensionRecipientCount: qualifiers.filter((m) => m.status === 'active')
      .length,
  };
  return new Map(
    scenario.distribution.map((member) => [
      member.userId,
      {
        calculationMode: scenario.calculationMode,
        feeContributions: member.feeContributions,
        agasajoContributions: member.agasajoContributions,
        feeInterest: member.feeInterest,
        agasajoInterest: member.agasajoInterest,
        attributedInterest: member.attributedInterest,
        personalThreshold: member.personalThreshold,
        ownInterest: member.ownInterestConsidered,
        reachesThreshold: member.reachesThreshold,
        bonus: member.bonus,
        thresholdExtra:
          scenario.calculationMode === 'standard' && member.reachesThreshold
            ? (cents(member.interestBeforeSuspension) -
                cents(member.attributedInterest)) /
              100
            : 0,
        group,
      },
    ]),
  );
}

export type CloseoutInterestBreakdown =
  ReturnType<typeof describeCloseoutInterest> extends Map<string, infer Detail>
    ? Detail
    : never;
