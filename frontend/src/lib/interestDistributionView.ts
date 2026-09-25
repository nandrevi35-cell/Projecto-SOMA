export interface SortableInterestMember {
  userId: string;
  fullName: string;
  status: string;
  feeContributions: number;
  agasajoContributions: number;
  attributedInterest: number;
  ownInterestConsidered: number;
  personalThreshold: number;
  reachesThreshold: boolean;
  payout: number;
}

export type InterestSortKey =
  | 'fullName'
  | 'contributions'
  | 'attributedInterest'
  | 'ownInterestConsidered'
  | 'personalThreshold'
  | 'reachesThreshold'
  | 'variation'
  | 'payout';

export type SortDirection = 'asc' | 'desc';
export type QualificationFilter = 'all' | 'qualifies' | 'does-not-qualify';
export type MembershipFilter = 'all' | 'active' | 'suspended';

export function interestVariation(member: SortableInterestMember): number {
  return Math.round((member.payout - member.attributedInterest) * 100) / 100;
}

export function filterAndSortInterestMembers<T extends SortableInterestMember>(
  members: T[],
  qualification: QualificationFilter,
  membership: MembershipFilter,
  sortKey: InterestSortKey,
  direction: SortDirection,
): T[] {
  const collator = new Intl.Collator('es', { sensitivity: 'base' });
  const sign = direction === 'asc' ? 1 : -1;
  const value = (member: T): number => {
    switch (sortKey) {
      case 'contributions': return member.feeContributions + member.agasajoContributions;
      case 'attributedInterest': return member.attributedInterest;
      case 'ownInterestConsidered': return member.ownInterestConsidered;
      case 'personalThreshold': return member.personalThreshold;
      case 'reachesThreshold': return Number(member.reachesThreshold);
      case 'variation': return interestVariation(member);
      case 'payout': return member.payout;
      default: return 0;
    }
  };

  return members
    .filter(member => qualification === 'all' || (qualification === 'qualifies' ? member.reachesThreshold : !member.reachesThreshold))
    .filter(member => membership === 'all' || member.status === membership)
    .sort((a, b) => {
      const comparison = sortKey === 'fullName'
        ? collator.compare(a.fullName, b.fullName)
        : value(a) - value(b);
      return sign * comparison || collator.compare(a.fullName, b.fullName) || a.userId.localeCompare(b.userId);
    });
}
