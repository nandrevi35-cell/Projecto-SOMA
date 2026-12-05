// Familias y avales (docs/familias-y-avales.md): reglas puras, sin base de datos.

export type RelationKind = 'parent' | 'step_parent' | 'partner' | 'sibling' | 'half_sibling' | 'grandparent' | 'uncle' | 'cousin' | 'in_law' | 'sibling_in_law' | 'other';

/**
 * Catálogo de parentescos. `a` es lo que user_a es de user_b; `b`, lo inverso. En los
 * simétricos (hermanos, primos…) las dos listas son iguales.
 */
export const RELATION_KINDS: Record<RelationKind, { label: string; a: string[]; b: string[] }> = {
    parent: { label: 'Padres e hijos', a: ['madre', 'padre'], b: ['hijo', 'hija'] },
    step_parent: { label: 'Padrastros e hijastros', a: ['madrastra', 'padrastro'], b: ['hijastro', 'hijastra'] },
    partner: { label: 'Pareja', a: ['esposa', 'esposo', 'pareja'], b: ['esposa', 'esposo', 'pareja'] },
    sibling: { label: 'Hermanos', a: ['hermana', 'hermano'], b: ['hermana', 'hermano'] },
    half_sibling: { label: 'Medio hermanos', a: ['media hermana', 'medio hermano'], b: ['media hermana', 'medio hermano'] },
    grandparent: { label: 'Abuelos y nietos', a: ['abuela', 'abuelo'], b: ['nieta', 'nieto'] },
    uncle: { label: 'Tíos y sobrinos', a: ['tía', 'tío'], b: ['sobrina', 'sobrino'] },
    cousin: { label: 'Primos', a: ['prima', 'primo'], b: ['prima', 'primo'] },
    in_law: { label: 'Suegros', a: ['suegra', 'suegro'], b: ['nuera', 'yerno'] },
    sibling_in_law: { label: 'Cuñados', a: ['cuñada', 'cuñado'], b: ['cuñada', 'cuñado'] },
    other: { label: 'Otro familiar', a: ['familiar'], b: ['familiar'] },
};

export interface Relationship {
    id?: string;
    userA: string;
    userB: string;
    kind: RelationKind;
    aRole: string;
    bRole: string;
}

/**
 * «personId es <role> de relativeId, y relativeId es su <inverseRole>» → la fila a guardar.
 * Lanza un Error con un texto para el admin si la combinación no existe (p. ej. madre ↔ tía).
 */
export function normalizeRelationship(personId: string, relativeId: string, role: string, inverseRole: string): Relationship {
    if (!personId || !relativeId) throw new Error('Elige a las dos personas.');
    if (personId === relativeId) throw new Error('Una persona no puede ser pariente de sí misma.');
    const r = (role || '').trim().toLowerCase();
    const inv = (inverseRole || '').trim().toLowerCase();
    for (const [kind, def] of Object.entries(RELATION_KINDS) as Array<[RelationKind, { a: string[]; b: string[] }]>) {
        if (def.a.includes(r) && def.b.includes(inv)) return { userA: personId, userB: relativeId, kind, aRole: r, bRole: inv };
        if (def.b.includes(r) && def.a.includes(inv)) return { userA: relativeId, userB: personId, kind, aRole: inv, bRole: r };
    }
    throw new Error(`«${role}» y «${inverseRole}» no forman un parentesco válido.`);
}

/** Qué es `userId` del otro en la relación («madre»), o null si no participa. */
export function roleOf(rel: Pick<Relationship, 'userA' | 'userB' | 'aRole' | 'bRole'>, userId: string): string | null {
    if (rel.userA === userId) return rel.aRole;
    if (rel.userB === userId) return rel.bRole;
    return null;
}

export function otherOf(rel: Pick<Relationship, 'userA' | 'userB'>, userId: string): string | null {
    if (rel.userA === userId) return rel.userB;
    if (rel.userB === userId) return rel.userA;
    return null;
}

export interface FamilyPerson { id: string; lastName?: string | null }

/**
 * Familias = personas unidas por parentescos (componentes conexos). Se nombran por el
 * apellido más repetido; quien no tiene parientes no forma familia.
 */
export function buildFamilies(relationships: Array<Pick<Relationship, 'userA' | 'userB'> & Partial<Pick<Relationship, 'kind' | 'aRole' | 'bRole'>>>, people: FamilyPerson[]) {
    const parent = new Map<string, string>();
    const find = (x: string): string => {
        let root = x;
        while (parent.get(root) !== root) root = parent.get(root)!;
        let cur = x;
        while (parent.get(cur) !== root) { const next = parent.get(cur)!; parent.set(cur, root); cur = next; }
        return root;
    };
    for (const rel of relationships) {
        for (const id of [rel.userA, rel.userB]) if (!parent.has(id)) parent.set(id, id);
        const a = find(rel.userA), b = find(rel.userB);
        if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
    }
    const byRoot = new Map<string, string[]>();
    for (const id of parent.keys()) {
        const root = find(id);
        byRoot.set(root, [...(byRoot.get(root) || []), id]);
    }
    const lastNameOf = new Map(people.map((p) => [p.id, (p.lastName || '').trim().toLowerCase()]));
    return [...byRoot.values()].map((memberIds) => {
        const counts = new Map<string, number>();
        for (const id of memberIds) {
            const name = lastNameOf.get(id);
            if (name) counts.set(name, (counts.get(name) || 0) + 1);
        }
        const top = [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0];
        const sorted = [...memberIds].sort();
        const couple = coupleName(relationships, new Set(memberIds), lastNameOf);
        return { id: sorted[0], name: couple ? `Familia ${capitalize(couple)}` : top ? `Familia ${capitalize(top)}` : 'Familia', memberIds: sorted };
    }).sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id));
}

/**
 * La pareja con más hijos registrados da el nombre a la familia: apellido del esposo y luego
 * el de la esposa («Andrade Vélez»), como se nombra en Ecuador.
 */
function coupleName(
    relationships: Array<Pick<Relationship, 'userA' | 'userB'> & Partial<Pick<Relationship, 'kind' | 'aRole' | 'bRole'>>>,
    members: Set<string>,
    lastNameOf: Map<string, string>,
): string | null {
    const children = (id: string) => relationships.filter((r) => r.kind === 'parent' && r.userA === id).length;
    let best: { name: string; kids: number } | null = null;
    for (const r of relationships) {
        if (r.kind !== 'partner' || !members.has(r.userA) || !members.has(r.userB)) continue;
        const kids = children(r.userA) + children(r.userB);
        if (kids === 0) continue;
        const [first, second] = r.aRole === 'esposa' && r.bRole !== 'esposa' ? [r.userB, r.userA] : [r.userA, r.userB];
        const names = [lastNameOf.get(first), lastNameOf.get(second)].filter((n): n is string => !!n);
        const name = [...new Set(names)].join(' ');
        if (name && (!best || kids > best.kids)) best = { name, kids };
    }
    return best?.name ?? null;
}

const capitalize = (text: string) => text.replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());

/** Edad en años cumplidos a la fecha `today` (YYYY-MM-DD de Ecuador); null si no hay fecha válida. */
export function ageOn(birthDate: string | null | undefined, today: string): number | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((birthDate || '').trim());
    const t = /^(\d{4})-(\d{2})-(\d{2})/.exec(today);
    if (!m || !t) return null;
    let age = Number(t[1]) - Number(m[1]);
    if (Number(t[2]) * 100 + Number(t[3]) < Number(m[2]) * 100 + Number(m[3])) age -= 1;
    return age >= 0 && age < 130 ? age : null;
}

export const ADULT_AGE = 18;

/** Día calendario de Ecuador (YYYY-MM-DD) del instante dado — reloj real, no TimeService. */
export function ecuadorToday(now: Date = new Date()): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export interface GuarantorCandidate {
    isSoma?: boolean;
    status?: string | null;
    birthDate?: string | null;
    /** Años de ciclos anteriores al del grupo en que fue socio. */
    priorCycles: number[];
}

/** Puede avalar quien es adulto, completó un ciclo anterior y está activo en el grupo. */
export function guarantorEligibility(candidate: GuarantorCandidate, today: string): { eligible: boolean; reasons: string[] } {
    const reasons: string[] = [];
    if (candidate.isSoma) reasons.push('SOMA no avala');
    const age = ageOn(candidate.birthDate, today);
    if (age === null) reasons.push('Sin fecha de nacimiento');
    else if (age < ADULT_AGE) reasons.push('Es menor de edad');
    if (candidate.priorCycles.length === 0) reasons.push('Es su primer ciclo');
    if (candidate.status && candidate.status !== 'active') reasons.push(candidate.status === 'suspended' ? 'Está suspendido' : 'No está activo');
    return { eligible: reasons.length === 0, reasons };
}

export interface RoutingMember {
    id: string;
    isSoma?: boolean;
    status?: string | null;
    birthDate?: string | null;
    familyHeadId: string | null;
    hasPhone: boolean;
}

export interface NotificationSuggestion {
    userId: string;
    headId: string;
    role: string;
    reason: string;
}

const CARE_ROLES = new Set(['madre', 'padre', 'abuela', 'abuelo']);

/**
 * Sugerencias de «a quién le llegan los avisos» según los parentescos: los avisos de un hijo
 * o nieto que todavía no tiene a nadie asignado, a su madre/padre (o abuelo) del mismo grupo.
 * Solo se sugiere si quien recibe no depende a su vez de otro (sin cadenas) y es adulto. Si
 * hay dos candidatos, gana la madre/padre, y entre iguales el que ya recibe más avisos.
 */
export function suggestNotificationRoutes(members: RoutingMember[], relationships: Relationship[], today: string): NotificationSuggestion[] {
    const byId = new Map(members.map((m) => [m.id, m]));
    const headsLoad = new Map<string, number>();
    for (const m of members) if (m.familyHeadId) headsLoad.set(m.familyHeadId, (headsLoad.get(m.familyHeadId) || 0) + 1);
    const out: NotificationSuggestion[] = [];
    for (const member of members) {
        if (member.isSoma || member.familyHeadId || member.status === 'settled') continue;
        const options: Array<{ headId: string; role: string; rank: number }> = [];
        for (const rel of relationships) {
            const other = otherOf(rel, member.id);
            if (!other) continue;
            const role = roleOf(rel, other)!;
            if (!CARE_ROLES.has(role)) continue;
            const head = byId.get(other);
            if (!head || head.isSoma || head.familyHeadId || !head.hasPhone || head.status === 'settled') continue;
            const headAge = ageOn(head.birthDate, today);
            if (headAge !== null && headAge < ADULT_AGE) continue;
            options.push({ headId: other, role, rank: role === 'madre' || role === 'padre' ? 0 : 1 });
        }
        if (options.length === 0) continue;
        options.sort((x, y) => x.rank - y.rank || (headsLoad.get(y.headId) || 0) - (headsLoad.get(x.headId) || 0) || x.headId.localeCompare(y.headId));
        const best = options[0];
        const age = ageOn(member.birthDate, today);
        const reason = !member.hasPhone ? 'no tiene WhatsApp propio'
            : age !== null && age < ADULT_AGE ? 'es menor de edad'
            : 'son familia en el grupo';
        out.push({ userId: member.id, headId: best.headId, role: best.role, reason });
    }
    return out;
}
