import { describe, expect, it } from 'vitest';
import { filterAndSortInterestMembers, interestVariation, type SortableInterestMember } from './interestDistributionView';

const members: SortableInterestMember[] = [
  { userId: '1', fullName: 'Ana', status: 'active', feeContributions: 100, agasajoContributions: 20, attributedInterest: 35.65, ownInterestConsidered: 5, personalThreshold: 23.18, reachesThreshold: false, payout: 8.39 },
  { userId: '2', fullName: 'Bruno', status: 'active', feeContributions: 180, agasajoContributions: 20, attributedInterest: 35.65, ownInterestConsidered: 40, personalThreshold: 23.18, reachesThreshold: true, payout: 47.13 },
  { userId: '3', fullName: 'Carla', status: 'suspended', feeContributions: 120, agasajoContributions: 20, attributedInterest: 24.95, ownInterestConsidered: 0, personalThreshold: 16.22, reachesThreshold: false, payout: 3.39 },
];

describe('annual interest table view', () => {
  it('calculates the signed net variation in cents', () => {
    expect(interestVariation(members[0])).toBe(-27.26);
    expect(interestVariation(members[1])).toBe(11.48);
  });

  it('sorts amounts in both directions without changing the input', () => {
    expect(filterAndSortInterestMembers(members, 'all', 'all', 'variation', 'asc').map(member => member.userId)).toEqual(['1', '3', '2']);
    expect(filterAndSortInterestMembers(members, 'all', 'all', 'variation', 'desc').map(member => member.userId)).toEqual(['2', '3', '1']);
    expect(members.map(member => member.userId)).toEqual(['1', '2', '3']);
  });

  it('filters qualification and membership independently', () => {
    expect(filterAndSortInterestMembers(members, 'does-not-qualify', 'suspended', 'fullName', 'asc').map(member => member.userId)).toEqual(['3']);
    expect(filterAndSortInterestMembers(members, 'qualifies', 'all', 'reachesThreshold', 'desc').map(member => member.userId)).toEqual(['2']);
  });
});
