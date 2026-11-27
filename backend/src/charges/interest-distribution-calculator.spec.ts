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

  it('halves suspended interest after the normal rule and shares the withheld half only with active qualifiers', () => {
    const result = calculateInterestDistribution(
      [
        participant('active-qualifier', 100, 0, 70),
        participant('suspended-qualifier', 100, 100, 140, 'suspended'),
        participant('active-non-qualifier', 100, 0),
      ],
      400,
      false,
    );
    const active = result.distribution.find(
      (member) => member.userId === 'active-qualifier',
    )!;
    const suspended = result.distribution.find(
      (member) => member.userId === 'suspended-qualifier',
    )!;
    const nonQualifier = result.distribution.find(
      (member) => member.userId === 'active-non-qualifier',
    )!;
    expect(suspended.attributedInterest).toBe(200);
    expect(suspended.interestBeforeSuspension).toBeGreaterThan(0);
    expect(suspended.payout).toBe(
      Math.round((suspended.interestBeforeSuspension / 2) * 100) / 100,
    );
    expect(suspended.suspensionWithheld).toBeGreaterThan(0);
    expect(active.suspensionRedistribution).toBe(suspended.suspensionWithheld);
    expect(nonQualifier.suspensionRedistribution).toBe(0);
    expect(result.suspensionUnallocated).toBe(0);
    expect(
      Math.round(
        result.distribution.reduce((sum, member) => sum + member.payout, 0) *
          100,
      ),
    ).toBe(40000);
  });

  it('leaves suspended interest unallocated when no active member meets the 65% rule', () => {
    const result = calculateInterestDistribution(
      [
        participant('suspended-qualifier', 100, 0, 70, 'suspended'),
        participant('active-non-qualifier', 100, 0),
      ],
      200,
      false,
    );
    expect(result.suspensionWithheld).toBeGreaterThan(0);
    expect(result.suspensionRedistributed).toBe(0);
    expect(result.suspensionUnallocated).toBe(result.unallocatedInterest);
    expect(
      Math.round(
        (result.distribution.reduce((sum, member) => sum + member.payout, 0) +
          result.unallocatedInterest) *
          100,
      ),
    ).toBe(20000);
  });

  it('splits a suspended non-qualifier’s retained interest equally among active qualifiers', () => {
    const result = calculateInterestDistribution(
      [
        participant('active-a', 100, 0, 70),
        participant('active-b', 100, 0, 70),
        participant('suspended', 100, 0, 20, 'suspended'),
        participant('active-non-qualifier', 100, 0),
      ],
      400,
      false,
    );
    const byId = new Map(
      result.distribution.map((member) => [member.userId, member]),
    );
    expect(byId.get('suspended')?.interestBeforeSuspension).toBe(30);
    expect(byId.get('suspended')?.payout).toBe(15);
    expect(byId.get('suspended')?.suspensionWithheld).toBe(15);
    expect(byId.get('active-a')?.suspensionRedistribution).toBe(7.5);
    expect(byId.get('active-b')?.suspensionRedistribution).toBe(7.5);
    expect(byId.get('active-non-qualifier')?.suspensionRedistribution).toBe(0);
    expect(result.suspensionRedistributed).toBe(15);
    expect(result.unallocatedInterest).toBe(0);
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

describe('configured annual policy', () => {
  it('applies the individual threshold, bonus and suspended retention, balancing cents', () => {
    const policy = {
      thresholdPercent: 80,
      bonusPercent: 5,
      suspensionRetentionPercent: 25,
    };
    const result = calculateInterestDistribution(
      [participant('a', 100, 0, 80), participant('b', 100, 0, 70, 'suspended')],
      200,
      false,
      policy,
    );
    const a = result.distribution.find((m) => m.userId === 'a')!;
    const b = result.distribution.find((m) => m.userId === 'b')!;
    expect(result.policy).toEqual(policy);
    expect(a.personalThreshold).toBe(80);
    expect(b.reachesThreshold).toBe(false);
    expect(b.bonus).toBe(5);
    expect(b.interestBeforeSuspension).toBe(75);
    expect(b.suspensionWithheld).toBe(18.75);
    expect(b.payout).toBe(56.25);
    expect(a.payout).toBe(143.75);
    expect(a.payout + b.payout + result.unallocatedInterest).toBe(200);
  });
  it('supports zero retention without losing a cent', () => {
    const result = calculateInterestDistribution(
      [participant('a', 100, 0, 0, 'suspended')],
      100.01,
      false,
      { thresholdPercent: 0, bonusPercent: 0, suspensionRetentionPercent: 0 },
    );
    expect(result.distribution[0].payout).toBe(100.01);
    expect(result.suspensionWithheld).toBe(0);
  });
  it('2027+: usa el interés que ganaron las bolsas y aplica las mismas normas', () => {
    // Ana ganó $0.90 + $0.22 con sus bolsas pero no pidió préstamos; Beto ganó $2.03 y pagó $3.
    const result = calculateInterestDistribution(
      [participant('ana', 10, 5, 0), participant('beto', 10, 0, 3)],
      999,
      false,
      undefined,
      { ana: { fee: 90, agasajo: 22 }, beto: { fee: 203, agasajo: 0 } },
    );
    const ana = result.distribution.find((m) => m.userId === 'ana')!;
    const beto = result.distribution.find((m) => m.userId === 'beto')!;
    expect(result.totalInterest).toBe(3.15);
    expect([result.feeFund, result.agasajoFund]).toEqual([2.93, 0.22]);
    expect([ana.feeInterest, ana.agasajoInterest, ana.attributedInterest]).toEqual([0.9, 0.22, 1.12]);
    expect(ana.reachesThreshold).toBe(false);
    expect(ana.payout).toBe(0.16);
    expect(beto.reachesThreshold).toBe(true);
    expect(beto.payout).toBe(2.99);
    expect(result.unallocatedInterest).toBe(0);
  });
  it('2027+: sin interés ganado no hay nada que repartir ni que quede sin asignar', () => {
    const result = calculateInterestDistribution([participant('ana', 10, 0)], 0, false, undefined, {});
    expect(result.totalInterest).toBe(0);
    expect(result.unallocatedInterest).toBe(0);
  });
});
