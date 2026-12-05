import { describe, expect, it } from 'vitest';
import { derivedHalfSiblings, derivedStepSiblings, genderOf, layoutFamilyTree, suggestFamilyLinks, type TreePerson } from './familyTree';
import type { Relationship } from './families';

// El caso real: Nilson y Edith son pareja; Jonathan y Nixon son de Nilson, Jeniffer de los dos y
// Edith tiene un hijo de otra pareja (medio hermano de los demás).
const people = new Map<string, TreePerson>([
    ['nilson', { id: 'nilson', firstName: 'Nilson', lastName: 'Andrade' }],
    ['edith', { id: 'edith', firstName: 'Edith', lastName: 'Vélez' }],
    ['jonathan', { id: 'jonathan', firstName: 'Jonathan', lastName: 'Andrade' }],
    ['nixon', { id: 'nixon', firstName: 'Nixon', lastName: 'Andrade' }],
    ['jeniffer', { id: 'jeniffer', firstName: 'Jeniffer', lastName: 'Andrade' }],
    ['luis', { id: 'luis', firstName: 'Luis', lastName: 'Mora' }],
]);
let n = 0;
const rel = (userA: string, userB: string, kind: string, aRole: string, bRole: string): Relationship => ({ id: `r${++n}`, userA, userB, kind, aRole, bRole });
const family = [
    rel('nilson', 'edith', 'partner', 'esposo', 'esposa'),
    rel('nilson', 'jonathan', 'parent', 'padre', 'hijo'),
    rel('nilson', 'nixon', 'parent', 'padre', 'hijo'),
    rel('nilson', 'jeniffer', 'parent', 'padre', 'hija'),
    rel('edith', 'jeniffer', 'parent', 'madre', 'hija'),
    rel('edith', 'luis', 'parent', 'madre', 'hijo'),
];
const ids = [...people.keys()];

describe('árbol familiar', () => {
    it('pone a los padres arriba, a la pareja junta y a los hijos abajo', () => {
        const tree = layoutFamilyTree(ids, family, people);
        const node = (id: string) => tree.nodes.get(id)!;
        expect(node('nilson').gen).toBe(0);
        expect(node('edith').gen).toBe(0);
        for (const kid of ['jonathan', 'nixon', 'jeniffer', 'luis']) expect(node(kid).gen).toBe(1);
        expect(Math.abs(node('nilson').x - node('edith').x)).toBeLessThan(200);
        expect(tree.partners).toHaveLength(1);
        // Nadie se encima.
        const row = [...tree.nodes.values()].filter((p) => p.gen === 1).sort((a, b) => a.x - b.x);
        for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeGreaterThanOrEqual(150);
    });

    it('separa los hijos de la pareja de los de una sola persona', () => {
        const tree = layoutFamilyTree(ids, family, people);
        const groups = tree.childGroups.map((g) => [g.kind, g.parents.join('+'), g.children.sort().join(',')]);
        expect(groups).toContainEqual(['couple', 'edith+nilson', 'jeniffer']);
        expect(groups).toContainEqual(['single', 'nilson', 'jonathan,nixon']);
        expect(groups).toContainEqual(['single', 'edith', 'luis']);
    });

    it('deduce los medio hermanos por la madre o el padre que comparten', () => {
        const half = derivedHalfSiblings(ids, family);
        expect(half).toContainEqual({ via: 'edith', a: ['jeniffer'], b: ['luis'] });
        expect(half.find((h) => h.via === 'nilson')).toEqual({ via: 'nilson', a: ['jonathan', 'nixon'], b: ['jeniffer'] });
    });

    it('sugiere los vínculos que faltan, con el género que ya se conoce', () => {
        const rels = [
            rel('nilson', 'edith', 'partner', 'esposo', 'esposa'),
            rel('nilson', 'jonathan', 'parent', 'padre', 'hijo'),
            rel('nixon', 'jonathan', 'sibling', 'hermano', 'hermano'),
        ];
        const out = suggestFamilyLinks(rels, people);
        expect(out.map((s) => [s.parentId, s.childId, s.parentRole, s.childRole, s.stepParentRole])).toEqual([
            ['edith', 'jonathan', 'madre', 'hijo', 'madrastra'],
            ['nilson', 'nixon', 'padre', 'hijo', 'padrastro'],
        ]);
        expect(out[0].reason).toBe('Edith es pareja de Nilson, que es padre de Jonathan');
        // Con sus dos padres ya registrados, no se sugiere otro.
        const full = [...rels, rel('rosa', 'jonathan', 'parent', 'madre', 'hijo')];
        expect(suggestFamilyLinks(full, people).map((s) => s.childId)).not.toContain('jonathan');
        // Ya registrado como padrastro: no se vuelve a sugerir.
        expect(suggestFamilyLinks([...rels, rel('edith', 'jonathan', 'step_parent', 'madrastra', 'hijastro')], people).map((s) => s.childId)).toEqual(['nixon']);
    });

    it('una persona con dos parejas queda en el centro y los hijos bajan de cada pareja', () => {
        const all = new Map(people);
        all.set('rosa', { id: 'rosa', firstName: 'Rosa', lastName: 'Paz', sexo: 'F' });
        all.set('pedro', { id: 'pedro', firstName: 'Pedro', lastName: 'Andrade', sexo: 'M' });
        const rels = [...family, rel('nilson', 'rosa', 'partner', 'esposo', 'esposa'), rel('nilson', 'pedro', 'parent', 'padre', 'hijo'), rel('rosa', 'pedro', 'parent', 'madre', 'hijo')];
        const tree = layoutFamilyTree([...all.keys()], rels, all);
        const xOf = (id: string) => tree.nodes.get(id)!.x;
        const [left, right] = [xOf('edith'), xOf('rosa')].sort((a, b) => a - b);
        expect(xOf('nilson')).toBeGreaterThan(left);
        expect(xOf('nilson')).toBeLessThan(right);
        expect(tree.childGroups.map((g) => g.parents.join('+'))).toEqual(expect.arrayContaining(['edith+nilson', 'nilson+rosa']));
        // Hermanastros: hijos solo de Nilson y solo de Edith.
        const steps = derivedStepSiblings([...all.keys()], rels);
        expect(steps).toEqual([{ a: ['jonathan', 'nixon', 'pedro'], b: ['luis'], viaA: 'nilson', viaB: 'edith' }]);
    });

    it('deduce si es hombre o mujer por sus roles', () => {
        expect(genderOf('edith', family)).toBe('f');
        expect(genderOf('luis', family)).toBe('m');
        expect(genderOf('nadie', family)).toBeNull();
    });
});
