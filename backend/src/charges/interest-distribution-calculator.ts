import { toCents } from '../common/money';
import { annualPolicy, type AnnualPolicy } from '../groups/annual-policy';

export interface InterestParticipant {
  userId: string;
  fullName: string;
  status: string;
  feeContributions: number;
  agasajoContributions: number;
  interestGenerated: number;
  interestPending: number;
  ahorro: number;
}

const cents = (amount: number) => toCents(amount);
const money = (amount: number) => amount / 100;

// Largest-remainder allocation keeps every category and final payout balanced to a cent.
function allocate(total: number, weights: number[], keys: string[]): number[] {
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0 || weightTotal <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (total * weight) / weightTotal);
  const result = exact.map(Math.floor);
  let remaining = total - result.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({
      index,
      fraction: value - result[index],
      key: keys[index],
    }))
    .sort((a, b) => b.fraction - a.fraction || a.key.localeCompare(b.key));
  for (const entry of order) {
    if (remaining-- <= 0) break;
    result[entry.index]++;
  }
  return result;
}

/**
 * Interés ya atribuido por socio, en centavos (grupos 2027+, docs/ahorro-extra.md §2.6): lo que
 * ganaron sus bolsas de cuota y agasajo, ya sin su aporte al fondo de premios. Sustituye el reparto
 * por aportes históricos; umbral, bono y retención se aplican igual.
 */
export type InterestAttribution = Record<string, { fee: number; agasajo: number }>;

export function calculateInterestDistribution(
  participants: InterestParticipant[],
  fund: number,
  includePending: boolean,
  configuredPolicy?: AnnualPolicy,
  attribution?: InterestAttribution,
) {
  const policy = annualPolicy(configuredPolicy);
  const attributed = (userId: string, key: 'fee' | 'agasajo') =>
    Math.max(0, Math.round(attribution?.[userId]?.[key] ?? 0));
  const totalInterestCents = attribution
    ? participants.reduce(
        (sum, member) =>
          sum + attributed(member.userId, 'fee') + attributed(member.userId, 'agasajo'),
        0,
      )
    : Math.max(0, cents(fund));
  const feeWeights = participants.map((member) =>
    Math.max(0, cents(member.feeContributions)),
  );
  const agasajoWeights = participants.map((member) =>
    Math.max(0, cents(member.agasajoContributions)),
  );
  const totalFee = feeWeights.reduce((sum, amount) => sum + amount, 0);
  const totalAgasajo = agasajoWeights.reduce((sum, amount) => sum + amount, 0);
  const feeShares = attribution
    ? participants.map((member) => attributed(member.userId, 'fee'))
    : [];
  const agasajoShares = attribution
    ? participants.map((member) => attributed(member.userId, 'agasajo'))
    : [];
  let feeFund = feeShares.reduce((sum, amount) => sum + amount, 0);
  let agasajoFund = agasajoShares.reduce((sum, amount) => sum + amount, 0);
  if (!attribution) {
    [feeFund, agasajoFund] = allocate(
      totalInterestCents,
      [totalFee, totalAgasajo],
      ['fee', 'agasajo'],
    );
    feeShares.push(
      ...allocate(feeFund, feeWeights, participants.map((member) => member.userId)),
    );
    agasajoShares.push(
      ...allocate(agasajoFund, agasajoWeights, participants.map((member) => member.userId)),
    );
  }
  const baseShare = participants.length
    ? totalInterestCents / participants.length
    : 0;
  const bonus = Math.round((baseShare * policy.bonusPercent) / 100);

  const distribution = participants.map((member, index) => {
    const attributedCents = feeShares[index] + agasajoShares[index];
    const personalThreshold = Math.ceil(
      (attributedCents * policy.thresholdPercent) / 100 - 1e-9,
    );
    const ownInterest = Math.max(
      0,
      cents(
        member.interestGenerated +
          (includePending ? member.interestPending : 0),
      ),
    );
    const reachesThreshold =
      attributedCents > 0 && ownInterest >= personalThreshold;
    return {
      userId: member.userId,
      fullName: member.fullName,
      status: member.status,
      feeContributions: money(feeWeights[index]),
      agasajoContributions: money(agasajoWeights[index]),
      feePercentage: totalFee ? (feeWeights[index] / totalFee) * 100 : 0,
      agasajoPercentage: totalAgasajo
        ? (agasajoWeights[index] / totalAgasajo) * 100
        : 0,
      feeInterest: money(feeShares[index]),
      agasajoInterest: money(agasajoShares[index]),
      attributedInterest: money(attributedCents),
      personalThreshold: money(personalThreshold),
      interestGenerated: money(Math.max(0, cents(member.interestGenerated))),
      interestPending: money(Math.max(0, cents(member.interestPending))),
      ownInterestConsidered: money(ownInterest),
      ahorro: member.ahorro,
      reachesThreshold,
      bonus: 0,
      payout: 0,
      interestBeforeSuspension: 0,
      suspensionWithheld: 0,
      suspensionRedistribution: 0,
    };
  });

  const qualifiers = distribution.filter((member) => member.reachesThreshold);
  const nonQualifiers = distribution.filter(
    (member) => !member.reachesThreshold && member.attributedInterest > 0,
  );
  const proposedNonQualifierPayouts = nonQualifiers.map(
    (member) => cents(member.ownInterestConsidered) + bonus,
  );
  const proposedTotal = proposedNonQualifierPayouts.reduce(
    (sum, amount) => sum + amount,
    0,
  );
  const qualifierBase = qualifiers.reduce(
    (sum, member) => sum + cents(member.attributedInterest),
    0,
  );
  const surplus = totalInterestCents - qualifierBase - proposedTotal;
  let calculationMode:
    'standard' | 'proportional-fallback' | 'no-contributions' = 'standard';

  if (attribution ? totalInterestCents === 0 : totalFee + totalAgasajo === 0) {
    calculationMode = 'no-contributions';
  } else if (!qualifiers.length || surplus < 0) {
    // Do not take away a qualifying member's contribution-based share to fund
    // another payout. Fall back to proportional shares if there is no surplus.
    calculationMode = 'proportional-fallback';
    distribution.forEach((member) => {
      member.payout = member.attributedInterest;
    });
  } else {
    nonQualifiers.forEach((member, index) => {
      member.payout = money(proposedNonQualifierPayouts[index]);
      member.bonus = money(bonus);
    });
    const qualifierExtras = allocate(
      surplus,
      qualifiers.map(() => 1),
      qualifiers.map((member) => member.userId),
    );
    qualifiers.forEach((member, index) => {
      member.payout = money(
        cents(member.attributedInterest) + qualifierExtras[index],
      );
    });
  }

  let suspensionWithheldCents = 0;
  distribution.forEach((member) => {
    member.interestBeforeSuspension = member.payout;
    if (member.status !== 'suspended') return;
    const originalCents = cents(member.payout);
    const payableCents = Math.round(
      (originalCents * (100 - policy.suspensionRetentionPercent)) / 100,
    );
    const withheldCents = originalCents - payableCents;
    member.payout = money(payableCents);
    member.suspensionWithheld = money(withheldCents);
    suspensionWithheldCents += withheldCents;
  });

  const activeQualifiers = distribution.filter(
    (member) => member.status === 'active' && member.reachesThreshold,
  );
  const suspensionExtras = allocate(
    suspensionWithheldCents,
    activeQualifiers.map(() => 1),
    activeQualifiers.map((member) => member.userId),
  );
  activeQualifiers.forEach((member, index) => {
    member.suspensionRedistribution = money(suspensionExtras[index]);
    member.payout = money(cents(member.payout) + suspensionExtras[index]);
  });
  const suspensionRedistributedCents = suspensionExtras.reduce(
    (sum, amount) => sum + amount,
    0,
  );
  const suspensionUnallocatedCents =
    suspensionWithheldCents - suspensionRedistributedCents;

  return {
    policy,
    totalInterest: money(totalInterestCents),
    feeFund: money(feeFund),
    agasajoFund: money(agasajoFund),
    totalFeeContributions: money(totalFee),
    totalAgasajoContributions: money(totalAgasajo),
    baseShare: money(Math.round(baseShare)),
    bonus: money(bonus),
    suspensionWithheld: money(suspensionWithheldCents),
    suspensionRedistributed: money(suspensionRedistributedCents),
    suspensionUnallocated: money(suspensionUnallocatedCents),
    calculationMode,
    unallocatedInterest: money(
      (calculationMode === 'no-contributions' ? totalInterestCents : 0) +
        suspensionUnallocatedCents,
    ),
    distribution: distribution.sort(
      (a, b) =>
        b.attributedInterest - a.attributedInterest ||
        a.userId.localeCompare(b.userId),
    ),
  };
}
