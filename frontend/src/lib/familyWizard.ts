// Asistente «Agregar familiar» (docs/familias-y-avales.md): a partir de una persona y una
// acción («agregar hijo con su pareja», «agregar hermano de los mismos padres»…) arma los
// parentescos exactos que hay que guardar. Puro, sin React.
import { RELATION_TYPES, roleForSexo, type Relationship } from './families';

export type WizardAction = 'partner' | 'child' | 'sibling' | 'parent' | 'other';

export const WIZARD_ACTIONS: Array<{ id: WizardAction; label: string; who: string }> = [
    { id: 'partner', label: 'Pareja', who: '¿Quién es su pareja?' },
    { id: 'child', label: 'Hijo o hija', who: '¿Quién es su hijo o hija?' },
    { id: 'sibling', label: 'Hermano o hermana', who: '¿Quién es su hermano o hermana?' },
    { id: 'parent', label: 'Madre o padre', who: '¿Quién es su madre o padre?' },
    { id: 'other', label: 'Otro familiar', who: '¿Quién es el familiar?' },
];

export type Sexo = 'F' | 'M' | null | undefined;

export interface WizardInput {
    action: WizardAction;
    mainId: string;
    otherId: string;
    /** child: con quién tuvo al hijo (null = otra persona no registrada). */
    coParentId?: string | null;
    /** sibling: padres de la persona principal que también son del hermano. */
    sharedParentIds?: string[];
    /** sibling sin padres compartidos: ¿hermanos completos o medio hermanos? */
    siblingKind?: 'full' | 'half';
    /** parent: qué es la pareja del nuevo padre/madre para la persona principal. */
    partnerRoles?: Record<string, 'parent' | 'step' | 'none'>;
    /** other: tipo de RELATION_TYPES visto desde la persona principal. */
    otherType?: string;
}

export interface RelationshipItem { personId: string; relativeId: string; role: string; inverseRole: string }

export const partnersOf = (id: string, rels: Relationship[]) =>
    rels.filter((r) => r.kind === 'partner' && (r.userA === id || r.userB === id)).map((r) => (r.userA === id ? r.userB : r.userA));
export const parentsOf = (id: string, rels: Relationship[]) =>
    rels.filter((r) => r.kind === 'parent' && r.userB === id).map((r) => r.userA);

const PAIRS: Record<string, [string, string]> = {
    parent: ['madre', 'padre'], child: ['hija', 'hijo'], partner: ['esposa', 'esposo'],
    sibling: ['hermana', 'hermano'], half: ['media hermana', 'medio hermano'],
    step: ['madrastra', 'padrastro'], stepChild: ['hijastra', 'hijastro'],
};

/**
 * Los parentescos a guardar, o la lista de personas a las que les falta el sexo para poder
 * nombrar su rol («madre» o «padre»).
 */
export function planRelatives(input: WizardInput, rels: Relationship[], sexoOf: (id: string) => Sexo): { items: RelationshipItem[]; missingSexo: string[] } {
    const items: RelationshipItem[] = [];
    const missing = new Set<string>();
    const role = (pair: [string, string], id: string) => {
        const r = roleForSexo(pair, sexoOf(id));
        if (!r) missing.add(id);
        return r ?? '';
    };
    const link = (personId: string, personPair: [string, string], relativeId: string, relativePair: [string, string]) => {
        if (!personId || !relativeId || personId === relativeId) return;
        items.push({ personId, relativeId, role: role(personPair, personId), inverseRole: role(relativePair, relativeId) });
    };
    const { mainId: main, otherId: other } = input;
    switch (input.action) {
        case 'partner':
            link(main, PAIRS.partner, other, PAIRS.partner);
            break;
        case 'child':
            link(main, PAIRS.parent, other, PAIRS.child);
            if (input.coParentId) link(input.coParentId, PAIRS.parent, other, PAIRS.child);
            break;
        case 'parent':
            link(other, PAIRS.parent, main, PAIRS.child);
            for (const [partner, kind] of Object.entries(input.partnerRoles ?? {})) {
                if (kind === 'parent') link(partner, PAIRS.parent, main, PAIRS.child);
                if (kind === 'step') link(partner, PAIRS.step, main, PAIRS.stepChild);
            }
            break;
        case 'sibling': {
            const shared = (input.sharedParentIds ?? []).filter((p) => parentsOf(main, rels).includes(p));
            // Con padres registrados, el hermano se conecta a ellos: ser hermanos (o medio
            // hermanos) se deduce de los padres que comparten.
            if (shared.length) for (const p of shared) link(p, PAIRS.parent, other, PAIRS.child);
            else if (input.siblingKind === 'half') link(main, PAIRS.half, other, PAIRS.half);
            else link(main, PAIRS.sibling, other, PAIRS.sibling);
            break;
        }
        case 'other': {
            const type = RELATION_TYPES.find((t) => t.id === input.otherType);
            if (type) link(main, type.person, other, type.relative);
            break;
        }
    }
    return { items, missingSexo: [...missing] };
}
