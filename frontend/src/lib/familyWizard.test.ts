import { describe, expect, it } from 'vitest';
import { planRelatives } from './familyWizard';
import type { Relationship } from './families';

const sexo: Record<string, 'F' | 'M'> = { nilson: 'M', edith: 'F', rosa: 'F', pedro: 'M', jeniffer: 'F', jonathan: 'M', tio: 'M' };
const sexoOf = (id: string) => sexo[id] ?? null;
const rels: Relationship[] = [
    { id: '1', userA: 'nilson', userB: 'edith', kind: 'partner', aRole: 'esposo', bRole: 'esposa' },
    { id: '2', userA: 'nilson', userB: 'jonathan', kind: 'parent', aRole: 'padre', bRole: 'hijo' },
    { id: '3', userA: 'edith', userB: 'jonathan', kind: 'parent', aRole: 'madre', bRole: 'hijo' },
];

describe('asistente «Agregar familiar»', () => {
    it('un hijo con su pareja registra a los dos padres', () => {
        expect(planRelatives({ action: 'child', mainId: 'nilson', otherId: 'jeniffer', coParentId: 'edith' }, rels, sexoOf).items).toEqual([
            { personId: 'nilson', relativeId: 'jeniffer', role: 'padre', inverseRole: 'hija' },
            { personId: 'edith', relativeId: 'jeniffer', role: 'madre', inverseRole: 'hija' },
        ]);
        // Con otra persona no registrada: solo Nilson.
        expect(planRelatives({ action: 'child', mainId: 'nilson', otherId: 'pedro', coParentId: null }, rels, sexoOf).items).toHaveLength(1);
    });

    it('un hermano se conecta a los padres que comparten; sin padres, queda como hermano', () => {
        expect(planRelatives({ action: 'sibling', mainId: 'jonathan', otherId: 'pedro', sharedParentIds: ['nilson'] }, rels, sexoOf).items).toEqual([
            { personId: 'nilson', relativeId: 'pedro', role: 'padre', inverseRole: 'hijo' },
        ]);
        expect(planRelatives({ action: 'sibling', mainId: 'jeniffer', otherId: 'pedro', siblingKind: 'half' }, rels, sexoOf).items).toEqual([
            { personId: 'jeniffer', relativeId: 'pedro', role: 'media hermana', inverseRole: 'medio hermano' },
        ]);
    });

    it('un padre nuevo puede traer a su pareja como madre o madrastra', () => {
        const out = planRelatives({ action: 'parent', mainId: 'pedro', otherId: 'nilson', partnerRoles: { edith: 'step' } }, rels, sexoOf);
        expect(out.items).toEqual([
            { personId: 'nilson', relativeId: 'pedro', role: 'padre', inverseRole: 'hijo' },
            { personId: 'edith', relativeId: 'pedro', role: 'madrastra', inverseRole: 'hijastro' },
        ]);
    });

    it('avisa a quién le falta el sexo para nombrar el rol', () => {
        const out = planRelatives({ action: 'other', mainId: 'tio', otherId: 'sinsexo', otherType: 'uncle' }, rels, sexoOf);
        expect(out.missingSexo).toEqual(['sinsexo']);
        expect(out.items[0]).toMatchObject({ role: 'tío', inverseRole: '' });
    });
});
