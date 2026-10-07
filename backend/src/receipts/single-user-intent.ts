import {
  AllocationService,
  AllocationResult,
} from '../charges/allocation.service';
import { parsePaymentTextHints } from './payment-text-hints';

export interface OwnIntentAllocation {
  allocationResult: AllocationResult;
  typeFilterByUser: Record<string, string[]>;
}

/** A self-referenced charge type can disambiguate an otherwise ambiguous receipt. */
export async function resolveOwnTypeHint(
  allocation: AllocationService,
  userId: string,
  groupId: string,
  amount: number,
  contextText: string,
  now:Date=new Date(),
): Promise<OwnIntentAllocation | null> {
  const ownHints = parsePaymentTextHints(contextText, userId, []).filter(
    (hint) => hint.ownerUserId === userId && hint.chargeTypes.length > 0,
  );
  // Multiple declarations might refer to a split payment, not one category.
  if (ownHints.length !== 1) return null;
  const hint = ownHints[0];
  if (hint.amount !== undefined && Math.abs(hint.amount - amount) >= 0.005)
    return null;

  const typeFilterByUser = { [userId]: [...new Set(hint.chargeTypes)] };
  const result = await allocation.buildAllocationForCandidates(
    [userId],
    groupId,
    amount,
    now,
    undefined,
    typeFilterByUser,
  );
  if (result.strategy !== 'exact_match' || result.ambiguousExactMatch)
    return null;
  return { allocationResult: result, typeFilterByUser };
}
