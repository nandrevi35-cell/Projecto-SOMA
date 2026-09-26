export interface MemberNameParts {
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
  second_last_name?: string | null;
}

/** Display order used in member lists throughout SOMA. */
export function formatMemberName(member: MemberNameParts): string {
  const surnames = [member.last_name, member.second_last_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const names = [member.first_name, member.middle_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return [surnames, names].filter(Boolean).join(' - ');
}
