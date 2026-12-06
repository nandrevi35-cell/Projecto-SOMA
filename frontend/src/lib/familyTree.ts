// Árbol familiar (docs/familias-y-avales.md): generaciones, posiciones, líneas, medio hermanos
// derivados y sugerencias de vínculos. Todo puro, sin React.
import { roleOf, type Relationship } from './families';

export interface TreePerson { id: string; firstName: string; lastName: string; /** Nombre completo para los textos. */ fullName?: string; sexo?: 'F' | 'M' | null }

/** Generación de userB menos la de userA para cada tipo de parentesco. */
const GEN_DELTA: Record<string, number> = {
    parent: 1, step_parent: 1, grandparent: 2, uncle: 1, in_law: 1,
    partner: 0, sibling: 0, half_sibling: 0, cousin: 0, sibling_in_law: 0, other: 0,
};

const FEMALE = new Set(['madre', 'hija', 'esposa', 'hermana', 'media hermana', 'abuela', 'nieta', 'tía', 'sobrina', 'prima', 'suegra', 'nuera', 'cuñada', 'madrastra', 'hijastra']);
const MALE = new Set(['padre', 'hijo', 'esposo', 'hermano', 'medio hermano', 'abuelo', 'nieto', 'tío', 'sobrino', 'primo', 'suegro', 'yerno', 'cuñado', 'padrastro', 'hijastro']);

/** El sexo registrado; si falta, se deduce de sus roles («madre» → f). null si no se sabe. */
export function genderOf(id: string, rels: Relationship[], people?: Map<string, TreePerson>): 'f' | 'm' | null {
    const sexo = people?.get(id)?.sexo;
    if (sexo === 'F') return 'f';
    if (sexo === 'M') return 'm';
    for (const rel of rels) {
        const role = roleOf(rel, id);
        if (role && FEMALE.has(role)) return 'f';
        if (role && MALE.has(role)) return 'm';
    }
    return null;
}

export const NODE_W = 150;
export const NODE_H = 58;
const GAP_X = 28;
const ROW_GAP = 84;
const PAD = 16;

export interface PlacedNode { id: string; gen: number; x: number; y: number }

export interface ChildGroup {
    /** Padres biológicos dibujados (1 o 2). */
    parents: string[];
    children: string[];
    /** Hijos de una pareja (centro de la pareja) o de una sola persona (medio hermanos de los demás). */
    kind: 'couple' | 'single';
}

export interface TreeLayout {
    nodes: Map<string, PlacedNode>;
    width: number;
    height: number;
    partners: Array<[string, string]>;
    childGroups: ChildGroup[];
    stepLinks: Array<[string, string]>;
    siblingLinks: Array<{ a: string; b: string; half: boolean }>;
    /** Parentescos que no se dibujan con línea (abuelos, tíos, primos, cuñados…). */
    others: Relationship[];
}

const parentsOf = (id: string, rels: Relationship[], kind = 'parent') =>
    rels.filter((r) => r.kind === kind && r.userB === id).map((r) => r.userA);

/**
 * Ubica a cada persona de una familia por generación (padres arriba, hijos abajo) y arma las
 * líneas: pareja lado a lado, hijos de la pareja desde el centro, hijos de una sola persona desde
 * ella (así se ven los medio hermanos), padrastros con línea punteada.
 */
export function layoutFamilyTree(memberIds: string[], allRels: Relationship[], people: Map<string, TreePerson>): TreeLayout {
    const members = new Set(memberIds);
    const rels = allRels.filter((r) => members.has(r.userA) && members.has(r.userB));

    // 1. Generaciones (BFS con el desfase de cada parentesco; el primero que llega manda).
    const gen = new Map<string, number>();
    const degree = (id: string) => rels.filter((r) => r.userA === id || r.userB === id).length;
    const order = [...memberIds].sort((a, b) => degree(b) - degree(a) || a.localeCompare(b));
    for (const start of order) {
        if (gen.has(start)) continue;
        gen.set(start, 0);
        const queue = [start];
        while (queue.length) {
            const cur = queue.shift()!;
            for (const r of rels) {
                const delta = GEN_DELTA[r.kind] ?? 0;
                if (r.userA === cur && !gen.has(r.userB)) { gen.set(r.userB, gen.get(cur)! + delta); queue.push(r.userB); }
                if (r.userB === cur && !gen.has(r.userA)) { gen.set(r.userA, gen.get(cur)! - delta); queue.push(r.userA); }
            }
        }
    }
    const minGen = Math.min(...gen.values());
    for (const [id, g] of gen) gen.set(id, g - minGen);
    const gens = [...new Set(gen.values())].sort((a, b) => a - b);

    // Parejas de la misma generación. Una persona puede tener varias (hijos con distintas
    // parejas): se dibuja en el centro con una pareja a cada lado.
    const partners: Array<[string, string]> = rels
        .filter((r) => r.kind === 'partner' && gen.get(r.userA) === gen.get(r.userB))
        .map((r) => [r.userA, r.userB]);
    const partnersOf = (id: string) => partners.filter(([a, b]) => a === id || b === id).map(([a, b]) => (a === id ? b : a));
    const name = (id: string) => (people.get(id)?.fullName || `${people.get(id)?.firstName ?? ''} ${people.get(id)?.lastName ?? ''}`).toLowerCase();
    const siblingsOf = (id: string) => rels.filter((r) => (r.kind === 'sibling' || r.kind === 'half_sibling') && (r.userA === id || r.userB === id))
        .map((r) => (r.userA === id ? r.userB : r.userA));

    // 2. Posiciones por generación.
    const x = new Map<string, number>();
    const center = (id: string) => (x.get(id) ?? 0) + NODE_W / 2;
    for (const g of gens) {
        const row = memberIds.filter((id) => gen.get(id) === g);
        const anchor = new Map<string, number>();
        const above = (id: string) => {
            const bio = parentsOf(id, rels).filter((p) => x.has(p));
            const step = parentsOf(id, rels, 'step_parent').filter((p) => x.has(p));
            const up = rels.filter((r) => (r.userB === id && (GEN_DELTA[r.kind] ?? 0) > 0 && x.has(r.userA))).map((r) => r.userA);
            const list = bio.length ? bio : step.length ? step : up;
            return list.length ? list.reduce((s, p) => s + center(p), 0) / list.length : undefined;
        };
        for (const id of row) { const a = above(id); if (a !== undefined) anchor.set(id, a); }
        // Sin padres dibujados: se ubica junto a sus hermanos o su pareja.
        for (let pass = 0; pass < 2; pass++) {
            for (const id of row) {
                if (anchor.has(id)) continue;
                const near = [...siblingsOf(id), ...partnersOf(id)].find((o) => anchor.has(o));
                if (near) anchor.set(id, anchor.get(near)! + 0.01);
            }
        }
        // Unidades: cada grupo de parejas junto (quien tiene padres en el árbol, primero).
        const used = new Set<string>();
        const units: Array<{ ids: string[]; key: number; tie: string }> = [];
        const sortedRow = [...row].sort((a, b) => (anchor.get(a) ?? Infinity) - (anchor.get(b) ?? Infinity) || name(a).localeCompare(name(b)));
        for (const id of sortedRow) {
            if (used.has(id)) continue;
            const ids = arrangeCouples(id, partnersOf, (o) => row.includes(o) && !used.has(o), anchor, name);
            ids.forEach((i) => used.add(i));
            const keys = ids.map((i) => anchor.get(i)).filter((k): k is number => k !== undefined);
            units.push({ ids, key: keys.length ? Math.min(...keys) : Infinity, tie: name(ids[0]) });
        }
        units.sort((a, b) => a.key - b.key || a.tie.localeCompare(b.tie));
        // Bloques de hermanos centrados bajo sus padres, sin solaparse.
        let cursor = 0;
        let i = 0;
        while (i < units.length) {
            let j = i + 1;
            while (j < units.length && Number.isFinite(units[i].key) && Math.abs(units[j].key - units[i].key) < 1) j++;
            const block = units.slice(i, j).flatMap((u) => u.ids);
            const width = block.length * NODE_W + (block.length - 1) * GAP_X;
            const wanted = Number.isFinite(units[i].key) ? units[i].key - width / 2 : cursor;
            let left = Math.max(cursor, wanted);
            for (const id of block) { x.set(id, left); left += NODE_W + GAP_X; }
            cursor = left + GAP_X;
            i = j;
        }
    }
    // Centra a cada pareja (o persona) sobre sus hijos, de abajo hacia arriba, sin cruzar a
    // quien tiene al lado: si hay espacio a la izquierda o a la derecha, se mueve.
    const kidsOf = (id: string) => rels.filter((r) => (r.kind === 'parent' || r.kind === 'step_parent') && r.userA === id).map((r) => r.userB).filter((k) => x.has(k));
    for (const g of [...gens].reverse().slice(1)) {
        const row = memberIds.filter((id) => gen.get(id) === g).sort((a, b) => x.get(a)! - x.get(b)!);
        const units: string[][] = [];
        for (const id of row) {
            const last = units[units.length - 1];
            if (last && last.some((m) => partnersOf(m).includes(id))) last.push(id); else units.push([id]);
        }
        units.forEach((unit, index) => {
            const kids = [...new Set(unit.flatMap(kidsOf))];
            if (!kids.length) return;
            const centers = kids.map(center);
            const width = unit.length * NODE_W + (unit.length - 1) * GAP_X;
            const wanted = (Math.min(...centers) + Math.max(...centers)) / 2 - width / 2;
            const prev = units[index - 1], next = units[index + 1];
            const minLeft = prev ? x.get(prev[prev.length - 1])! + NODE_W + GAP_X : -Infinity;
            const maxLeft = next ? x.get(next[0])! - GAP_X - width : Infinity;
            const left = Math.min(Math.max(wanted, minLeft), maxLeft);
            unit.forEach((id, i) => x.set(id, left + i * (NODE_W + GAP_X)));
        });
    }
    const minX = Math.min(...[...x.values()]);
    const nodes = new Map<string, PlacedNode>();
    for (const id of memberIds) {
        nodes.set(id, { id, gen: gen.get(id)!, x: (x.get(id)! - minX) + PAD, y: gen.get(id)! * (NODE_H + ROW_GAP) + PAD });
    }
    const width = Math.max(...[...nodes.values()].map((n) => n.x)) + NODE_W + PAD;
    const height = Math.max(...[...nodes.values()].map((n) => n.y)) + NODE_H + PAD;

    // 3. Líneas.
    const groups = new Map<string, ChildGroup>();
    for (const child of memberIds) {
        const ps = parentsOf(child, rels).sort();
        if (!ps.length) continue;
        const key = ps.join('|');
        const group = groups.get(key) ?? { parents: ps, children: [], kind: ps.length >= 2 ? 'couple' as const : 'single' as const };
        group.children.push(child);
        groups.set(key, group);
    }
    const sharesParent = (a: string, b: string) => parentsOf(a, rels).some((p) => parentsOf(b, rels).includes(p));
    const siblingLinks = rels
        .filter((r) => (r.kind === 'sibling' || r.kind === 'half_sibling') && !sharesParent(r.userA, r.userB))
        .map((r) => ({ a: r.userA, b: r.userB, half: r.kind === 'half_sibling' }));
    const drawn = new Set(['parent', 'step_parent', 'partner', 'sibling', 'half_sibling']);
    return {
        nodes, width, height, partners,
        childGroups: [...groups.values()].map((g) => ({ ...g, children: g.children.sort((a, b) => nodes.get(a)!.x - nodes.get(b)!.x) })),
        stepLinks: rels.filter((r) => r.kind === 'step_parent').map((r) => [r.userA, r.userB] as [string, string]),
        siblingLinks,
        others: rels.filter((r) => !drawn.has(r.kind) || (r.kind === 'partner' && !partners.some(([a, b]) => (a === r.userA && b === r.userB) || (a === r.userB && b === r.userA)))),
    };
}

/**
 * Ordena a una persona con sus parejas (y las parejas de sus parejas) en una fila: con una
 * persona con varias parejas en el centro, mitad a cada lado; si es una cadena, en orden.
 */
function arrangeCouples(
    start: string,
    partnersOf: (id: string) => string[],
    available: (id: string) => boolean,
    anchor: Map<string, number>,
    name: (id: string) => string,
): string[] {
    const group = new Set([start]);
    const queue = [start];
    while (queue.length) {
        for (const o of partnersOf(queue.shift()!)) if (!group.has(o) && available(o)) { group.add(o); queue.push(o); }
    }
    const ids = [...group];
    if (ids.length <= 2) return ids.sort((a, b) => (anchor.get(a) ?? Infinity) - (anchor.get(b) ?? Infinity) || name(a).localeCompare(name(b)));
    const degree = (id: string) => partnersOf(id).filter((o) => group.has(o)).length;
    const hub = [...ids].sort((a, b) => degree(b) - degree(a) || name(a).localeCompare(name(b)))[0];
    if (ids.every((id) => id === hub || degree(id) === 1)) {
        const others = ids.filter((id) => id !== hub).sort((a, b) => name(a).localeCompare(name(b)));
        const half = Math.ceil(others.length / 2);
        return [...others.slice(0, half), hub, ...others.slice(half)];
    }
    // Cadena: desde un extremo, siguiendo las parejas.
    const startAt = ids.find((id) => degree(id) === 1) ?? hub;
    const out: string[] = [];
    const seen = new Set<string>();
    const walk = (id: string) => {
        seen.add(id); out.push(id);
        for (const o of partnersOf(id)) if (group.has(o) && !seen.has(o)) walk(o);
    };
    walk(startAt);
    return out;
}

/**
 * Hermanastros: hijos de dos personas que son pareja, cada uno hijo de solo una de ellas.
 */
export function derivedStepSiblings(memberIds: string[], rels: Relationship[]): Array<{ a: string[]; b: string[]; viaA: string; viaB: string }> {
    const members = new Set(memberIds);
    const kids = (id: string) => rels.filter((r) => r.kind === 'parent' && r.userA === id && members.has(r.userB)).map((r) => r.userB);
    const out: Array<{ a: string[]; b: string[]; viaA: string; viaB: string }> = [];
    for (const r of rels) {
        if (r.kind !== 'partner' || !members.has(r.userA) || !members.has(r.userB)) continue;
        const ka = kids(r.userA), kb = kids(r.userB);
        const onlyA = ka.filter((k) => !kb.includes(k)), onlyB = kb.filter((k) => !ka.includes(k));
        if (onlyA.length && onlyB.length) out.push({ a: onlyA, b: onlyB, viaA: r.userA, viaB: r.userB });
    }
    return out;
}

/**
 * Medio hermanos que salen de los padres registrados: hijos de la misma persona cuyo otro
 * padre o madre no es el mismo (o no está registrado para uno de ellos).
 */
export function derivedHalfSiblings(memberIds: string[], rels: Relationship[]): Array<{ via: string; a: string[]; b: string[] }> {
    const out: Array<{ via: string; a: string[]; b: string[] }> = [];
    const members = new Set(memberIds);
    for (const parent of memberIds) {
        const kids = rels.filter((r) => r.kind === 'parent' && r.userA === parent && members.has(r.userB)).map((r) => r.userB);
        if (kids.length < 2) continue;
        const bySet = new Map<string, string[]>();
        for (const kid of kids) {
            const key = parentsOf(kid, rels).filter((p) => p !== parent).sort().join('|');
            bySet.set(key, [...(bySet.get(key) || []), kid]);
        }
        const sets = [...bySet.values()];
        for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) out.push({ via: parent, a: sets[i], b: sets[j] });
    }
    return out;
}

export interface LinkSuggestion {
    id: string;
    /** Quién sería padre o madre, y de quién. */
    parentId: string;
    childId: string;
    reason: string;
    /** Roles propuestos; null si no se puede saber (hombre o mujer) y hay que elegir. */
    parentRole: string | null;
    childRole: string | null;
    stepParentRole: string | null;
    stepChildRole: string | null;
}

/**
 * Vínculos que faltan y probablemente existen, para confirmar con un toque:
 * - la pareja de un padre/madre también lo es de sus hijos (o es su padrastro/madrastra);
 * - quien es hermano de alguien comparte sus padres.
 * Nunca se guardan solos.
 */
export function suggestFamilyLinks(rels: Relationship[], people: Map<string, TreePerson>): LinkSuggestion[] {
    const related = (a: string, b: string) => rels.some((r) => (r.userA === a && r.userB === b) || (r.userA === b && r.userB === a));
    const first = (id: string) => people.get(id)?.firstName ?? '';
    const out = new Map<string, LinkSuggestion>();
    const add = (parentId: string, childId: string, reason: string) => {
        const id = `parent:${parentId}:${childId}`;
        // Ya tiene a sus dos padres registrados: no se sugiere un tercero.
        if (out.has(id) || related(parentId, childId) || parentId === childId || parentsOf(childId, rels).length >= 2) return;
        const pg = genderOf(parentId, rels, people), cg = genderOf(childId, rels, people);
        out.set(id, {
            id, parentId, childId, reason,
            parentRole: pg === 'f' ? 'madre' : pg === 'm' ? 'padre' : null,
            childRole: cg === 'f' ? 'hija' : cg === 'm' ? 'hijo' : null,
            stepParentRole: pg === 'f' ? 'madrastra' : pg === 'm' ? 'padrastro' : null,
            stepChildRole: cg === 'f' ? 'hijastra' : cg === 'm' ? 'hijastro' : null,
        });
    };
    for (const r of rels) {
        if (r.kind === 'partner') {
            for (const [p, q] of [[r.userA, r.userB], [r.userB, r.userA]]) {
                for (const child of rels.filter((c) => c.kind === 'parent' && c.userA === p).map((c) => c.userB)) {
                    add(q, child, `${first(q)} es pareja de ${first(p)}, que es ${roleOf(rels.find((c) => c.kind === 'parent' && c.userA === p && c.userB === child)!, p)} de ${first(child)}`);
                }
            }
        }
        if (r.kind === 'sibling') {
            for (const [a, b] of [[r.userA, r.userB], [r.userB, r.userA]]) {
                for (const parent of parentsOf(b, rels)) add(parent, a, `${first(a)} es ${roleOf(r, a)} de ${first(b)}`);
            }
        }
    }
    return [...out.values()];
}
