import { normalize } from './dependent-mention';
import type { PhoneMatch } from './phone-resolution.service';

/** A receipt addressed to its WhatsApp sender is not evidence of an incoming payment. */
export function looksLikeOwnDestination(
  destinationName: string | undefined,
  member: PhoneMatch,
): boolean {
  if (!destinationName) return false;
  const normalized = normalize(destinationName);
  const first = normalize(member.firstName || '');
  const last = normalize(member.lastName || '');
  if (!first || !last) return false;
  return normalized.includes(first) && normalized.includes(last);
}
