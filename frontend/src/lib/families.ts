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
    /** Cuenta adicional de otro socio: sus avisos van siempre a su dueño (docs/cuenta-adicional.md). */
    isExtraAccount?: boolean;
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

/**
 * Tipos de parentesco para el formulario: «X es ___ de Y». El rol exacto («madre» o «padre»)
 * sale del sexo registrado de cada persona; solo se pregunta si falta.
 * person = lo que X es de Y, relative = lo que Y es de X; cada par es [mujer, hombre].
 */
export const RELATION_TYPES: Array<{ id: string; label: string; person: [string, string]; relative: [string, string] }> = [
    { id: 'parent', label: 'Madre o padre', person: ['madre', 'padre'], relative: ['hija', 'hijo'] },
    { id: 'child', label: 'Hijo o hija', person: ['hija', 'hijo'], relative: ['madre', 'padre'] },
    { id: 'partner', label: 'Pareja (esposo o esposa)', person: ['esposa', 'esposo'], relative: ['esposa', 'esposo'] },
    { id: 'sibling', label: 'Hermano o hermana', person: ['hermana', 'hermano'], relative: ['hermana', 'hermano'] },
    { id: 'half_sibling', label: 'Medio hermano o media hermana', person: ['media hermana', 'medio hermano'], relative: ['media hermana', 'medio hermano'] },
    { id: 'grandparent', label: 'Abuelo o abuela', person: ['abuela', 'abuelo'], relative: ['nieta', 'nieto'] },
    { id: 'grandchild', label: 'Nieto o nieta', person: ['nieta', 'nieto'], relative: ['abuela', 'abuelo'] },
    { id: 'uncle', label: 'Tío o tía', person: ['tía', 'tío'], relative: ['sobrina', 'sobrino'] },
    { id: 'nephew', label: 'Sobrino o sobrina', person: ['sobrina', 'sobrino'], relative: ['tía', 'tío'] },
    { id: 'cousin', label: 'Primo o prima', person: ['prima', 'primo'], relative: ['prima', 'primo'] },
    { id: 'step_parent', label: 'Padrastro o madrastra', person: ['madrastra', 'padrastro'], relative: ['hijastra', 'hijastro'] },
    { id: 'step_child', label: 'Hijastro o hijastra', person: ['hijastra', 'hijastro'], relative: ['madrastra', 'padrastro'] },
    { id: 'in_law', label: 'Suegro o suegra', person: ['suegra', 'suegro'], relative: ['nuera', 'yerno'] },
    { id: 'child_in_law', label: 'Yerno o nuera', person: ['nuera', 'yerno'], relative: ['suegra', 'suegro'] },
    { id: 'sibling_in_law', label: 'Cuñado o cuñada', person: ['cuñada', 'cuñado'], relative: ['cuñada', 'cuñado'] },
    { id: 'other', label: 'Otro familiar', person: ['familiar', 'familiar'], relative: ['familiar', 'familiar'] },
];

/** Rol según el sexo ('F' → primero, 'M' → segundo); null si no se sabe y hay que elegir. */
export function roleForSexo(pair: [string, string], sexo: 'F' | 'M' | null | undefined): string | null {
    if (pair[0] === pair[1]) return pair[0];
    return sexo === 'F' ? pair[0] : sexo === 'M' ? pair[1] : null;
}

/** El tipo del formulario para una relación guardada, visto desde `personId`. */
export function relationTypeOf(rel: Relationship, personId: string): string {
    const role = roleOf(rel, personId);
    return RELATION_TYPES.find((t) => role !== null && t.person.includes(role))?.id ?? 'other';
}
