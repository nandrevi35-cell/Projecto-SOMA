import { normalize } from './dependent-mention';
import type { PhoneMatch } from './phone-resolution.service';

/** The sender being named as receiver requires checking the group's destination
 * account; the name alone also matches a receiver account holder paying their fees. */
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
