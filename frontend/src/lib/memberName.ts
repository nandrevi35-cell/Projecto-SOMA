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

export interface PersonNameParts {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  secondLastName?: string | null;
}

/** Igual que formatMemberName, para datos en camelCase. Nombre completo en TODOS los paneles. */
export function formatPersonName(person: PersonNameParts): string {
  return formatMemberName({
    first_name: person.firstName,
    middle_name: person.middleName,
    last_name: person.lastName,
    second_last_name: person.secondLastName,
  });
}
