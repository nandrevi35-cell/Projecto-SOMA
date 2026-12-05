// Familias, avisos y avales (docs/familias-y-avales.md): tipos y reglas puras de pantalla.

export interface RelationKindDef { kind: string; label: string; a: string[]; b: string[] }

export interface Relationship { id: string; userA: string; userB: string; kind: string; aRole: string; bRole: string }

export interface Family { id: string; name: string; memberIds: string[] }

export interface FamiliesResponse { kinds: RelationKindDef[]; relationships: Relationship[]; families: Family[] }

export interface ResponsibilityMember {
    id: string;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    secondLastName?: string | null;
    isSoma: boolean;
    age: number | null;
    hasPhone: boolean;
    status: string | null;
    familyHeadId: string | null;
    familyHeadName: string | null;
    notificationMode: 'own' | 'head_only' | 'both' | null;
    guarantorId: string | null;
    guarantorSetAt: string | null;
    priorCycles: number[];
    isNew: boolean;
    canGuarantee: { eligible: boolean; reasons: string[] };
    relatives: Array<{ userId: string; role: string | null; relationshipId: string }>;
}

export interface NotificationSuggestion { userId: string; headId: string; role: string; reason: string }

export interface ResponsibilitiesResponse {
    group: { id: string; name: string; cycleYear: number };
    members: ResponsibilityMember[];
    suggestions: NotificationSuggestion[];
}

export interface GuarantorChargeSummary {
    guarantorId: string;
    guarantorName: string;
    memberName: string;
    debt: number;
    fromMember: number;
    fromGuarantor: number;
    stillOwed: number;
    lentSavings: number;
    actionId: string | null;
}

/** Todos los roles que se pueden elegir para «X es ___ de Y». */
export function allRoles(kinds: RelationKindDef[]): string[] {
    return [...new Set(kinds.flatMap((k) => [...k.a, ...k.b]))];
}

/** Roles inversos posibles para un rol elegido («madre» → hijo, hija). */
export function inverseRoles(kinds: RelationKindDef[], role: string): string[] {
    const out = new Set<string>();
    for (const k of kinds) {
        if (k.a.includes(role)) k.b.forEach((r) => out.add(r));
        if (k.b.includes(role)) k.a.forEach((r) => out.add(r));
    }
    return [...out];
}

/** Lo que `userId` es del otro en la relación. */
export function roleOf(rel: Relationship, userId: string): string | null {
    if (rel.userA === userId) return rel.aRole;
    if (rel.userB === userId) return rel.bRole;
    return null;
}

export const capitalizeRole = (role: string | null | undefined) => role ? role.charAt(0).toUpperCase() + role.slice(1) : '';

export interface Household { head: ResponsibilityMember | { id: string; name: string; outside: true }; dependents: ResponsibilityMember[] }

/**
 * Hogares de avisos: quien recibe los avisos de otros, con sus dependientes. El responsable
 * de SOMA puede no ser socio del grupo (outside).
 */
export function buildHouseholds(members: ResponsibilityMember[]): Household[] {
    const byId = new Map(members.map((m) => [m.id, m]));
    const groups = new Map<string, ResponsibilityMember[]>();
    for (const m of members) if (m.familyHeadId) groups.set(m.familyHeadId, [...(groups.get(m.familyHeadId) || []), m]);
    return [...groups.entries()].map(([headId, dependents]) => {
        const head = byId.get(headId) ?? { id: headId, name: dependents[0]?.familyHeadName || 'Responsable', outside: true as const };
        return { head, dependents };
    }).sort((x, y) => y.dependents.length - x.dependents.length);
}

/** Avalados de cada aval. */
export function guaranteesByGuarantor(members: ResponsibilityMember[]): Map<string, ResponsibilityMember[]> {
    const out = new Map<string, ResponsibilityMember[]>();
    for (const m of members) if (m.guarantorId) out.set(m.guarantorId, [...(out.get(m.guarantorId) || []), m]);
    return out;
}

export const NOTIFICATION_MODE_LABEL: Record<'own' | 'head_only' | 'both', string> = {
    own: 'Directo a la persona',
    head_only: 'Solo al responsable',
    both: 'A los dos',
};
