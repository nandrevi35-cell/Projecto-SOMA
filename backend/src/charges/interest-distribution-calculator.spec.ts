import {
  calculateInterestDistribution,
  InterestParticipant,
} from './interest-distribution-calculator';

const participant = (
  userId: string,
  feeContributions: number,
  agasajoContributions: number,
  interestGenerated = 0,
  status = 'active',
): InterestParticipant => ({
  userId,
  fullName: userId,
  status,
  feeContributions,
  agasajoContributions,
  interestGenerated,
  interestPending: 0,
  ahorro: 0,
});

describe('annual interest distribution', () => {
  it('splits the fund by historical fee and agasajo contributions', () => {
    const result = calculateInterestDistribution(
      [participant('a', 100, 0, 40), participant('b', 100, 20, 60)],
      220,
      false,
    );
    expect(result.feeFund).toBe(200);
    expect(result.agasajoFund).toBe(20);
    const a = result.distribution.find((member) => member.userId === 'a')!;
    const b = result.distribution.find((member) => member.userId === 'b')!;
    expect(a.feeInterest).toBe(100);
    expect(a.agasajoInterest).toBe(0);
    expect(a.attributedInterest).toBe(100);
    expect(b.attributedInterest).toBe(120);
    expect(a.personalThreshold).toBe(65);
    expect(b.personalThreshold).toBe(78);
    expect(a.reachesThreshold).toBe(false);
    expect(b.reachesThreshold).toBe(false);
    expect(result.calculationMode).toBe('proportional-fallback');
    expect(
      result.distribution.reduce((sum, member) => sum + member.payout, 0),
    ).toBe(220);
  });

  it('compares each borrower interest with 65% of that member attribution', () => {
    const result = calculateInterestDistribution(
      [participant('a', 100, 0, 65), participant('b', 100, 0, 20)],
      200,
      false,
    );
    const a = result.distribution.find((member) => member.userId === 'a')!;
    const b = result.distribution.find((member) => member.userId === 'b')!;
    expect(a.reachesThreshold).toBe(true);
    expect(b.reachesThreshold).toBe(false);
    expect(b.bonus).toBe(10);
    expect(b.payout).toBe(30);
    expect(a.payout).toBe(170);
  });

  it('preserves each qualifying contribution share and splits only the surplus equally', () => {
    const result = calculateInterestDistribution(
      [
        participant('fees-only', 100, 0, 70),
        participant('fees-and-agasajo', 100, 100, 140),
        participant('does-not-qualify', 100, 0),
      ],
      400,
      false,
    );
    const feesOnly = result.distribution.find(
      (member) => member.userId === 'fees-only',
    )!;
    const both = result.distribution.find(
      (member) => member.userId === 'fees-and-agasajo',
    )!;
    const nonQualifier = result.distribution.find(
      (member) => member.userId === 'does-not-qualify',
    )!;
    expect(result.calculationMode).toBe('standard');
    expect(feesOnly.attributedInterest).toBe(100);
    expect(both.attributedInterest).toBe(200);
    expect(feesOnly.reachesThreshold).toBe(true);
    expect(both.reachesThreshold).toBe(true);
    expect(nonQualifier.payout).toBe(13.33);
    expect(both.payout).toBeGreaterThan(feesOnly.payout);
    expect(
      Math.abs(
        Math.round((feesOnly.payout - feesOnly.attributedInterest) * 100) -
          Math.round((both.payout - both.attributedInterest) * 100),
      ),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.round(
        result.distribution.reduce((sum, member) => sum + member.payout, 0) *
          100,
      ),
    ).toBe(40000);
  });

  it('does not subsidize non-qualifiers by reducing qualifying contribution shares', () => {
    const result = calculateInterestDistribution(
      [participant('qualifies', 99, 0, 129), participant('small-share', 1, 0)],
      200,
      false,
    );
    expect(result.calculationMode).toBe('proportional-fallback');
    expect(result.distribution.map((member) => member.payout)).toEqual([
      198, 2,
    ]);
  });

  it('keeps suspended and settled members in the historical contribution base', () => {
    const result = calculateInterestDistribution(
      [
        participant('active', 100, 20, 100),
        { ...participant('suspended', 100, 20, 0, 'suspended'), ahorro: 0 },
      ],
      120,
      false,
    );
    expect(
      result.distribution.find((member) => member.userId === 'suspended')
        ?.attributedInterest,
    ).toBe(60);
    expect(result.totalFeeContributions).toBe(200);
    expect(result.totalAgasajoContributions).toBe(40);
  });

  it('uses projected pending borrower interest only for the projected threshold', () => {
    const members = [participant('a', 100, 0, 0), participant('b', 100, 0, 0)];
    members[0].interestPending = 100;
    const current = calculateInterestDistribution(members, 100, false);
    const projected = calculateInterestDistribution(members, 200, true);
    expect(
      current.distribution.find((member) => member.userId === 'a')
        ?.reachesThreshold,
    ).toBe(false);
    expect(
      projected.distribution.find((member) => member.userId === 'a')
        ?.reachesThreshold,
    ).toBe(true);
  });

  it('reconciles odd cents and reports a fund without contributions as unallocated', () => {
    const result = calculateInterestDistribution(
      [
        participant('a', 1, 0, 1),
        participant('b', 1, 0, 1),
        participant('c', 1, 0, 1),
      ],
      0.05,
      false,
    );
    expect(
      Math.round(
        result.distribution.reduce((sum, member) => sum + member.payout, 0) *
          100,
      ),
    ).toBe(5);
    const empty = calculateInterestDistribution(
      [participant('a', 0, 0)],
      10,
      false,
    );
    expect(empty.unallocatedInterest).toBe(10);
    expect(empty.distribution[0].payout).toBe(0);
  });
});
