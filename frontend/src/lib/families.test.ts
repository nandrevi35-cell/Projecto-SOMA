import { describe, expect, it } from 'vitest';
import { buildHouseholds, guaranteesByGuarantor, inverseRoles, type RelationKindDef, type ResponsibilityMember } from './families';
import { guarantorPayload, relationshipPayload } from './apiPayloads';

const kinds: RelationKindDef[] = [
    { kind: 'parent', label: 'Padres e hijos', a: ['madre', 'padre'], b: ['hijo', 'hija'] },
    { kind: 'sibling', label: 'Hermanos', a: ['hermana', 'hermano'], b: ['hermana', 'hermano'] },
];

const member = (id: string, extra: Partial<ResponsibilityMember> = {}): ResponsibilityMember => ({
    id, firstName: id, lastName: 'X', isSoma: false, age: 30, hasPhone: true, status: 'active', familyHeadId: null,
    familyHeadName: null, notificationMode: 'own', guarantorId: null, guarantorSetAt: null, priorCycles: [], isNew: true,
    canGuarantee: { eligible: false, reasons: [] }, relatives: [], ...extra,
});

describe('familias en pantalla', () => {
    it('ofrece solo los roles inversos que forman parentesco', () => {
        expect(inverseRoles(kinds, 'madre')).toEqual(['hijo', 'hija']);
        expect(inverseRoles(kinds, 'hija')).toEqual(['madre', 'padre']);
        expect(inverseRoles(kinds, 'hermano')).toEqual(['hermana', 'hermano']);
    });

    it('agrupa los avisos por responsable, incluido uno que no es socio', () => {
        const households = buildHouseholds([
            member('mama'), member('a', { familyHeadId: 'mama' }), member('b', { familyHeadId: 'mama' }),
            member('soma', { isSoma: true, familyHeadId: 'fuera', familyHeadName: 'Rosa Prueba' }),
        ]);
        expect(households.map((h) => [h.head.id, h.dependents.map((d) => d.id)])).toEqual([['mama', ['a', 'b']], ['fuera', ['soma']]]);
        expect('outside' in households[1].head).toBe(true);
    });

    it('lista los avalados de cada aval', () => {
        const map = guaranteesByGuarantor([member('aval'), member('n1', { guarantorId: 'aval' }), member('n2', { guarantorId: 'aval' })]);
        expect(map.get('aval')?.map((m) => m.id)).toEqual(['n1', 'n2']);
    });

    it('arma los cuerpos exactos de los DTO', () => {
        expect(relationshipPayload({ personId: 'p', relativeId: 'r', role: 'madre', inverseRole: 'hijo', extra: 1 } as never))
            .toEqual({ personId: 'p', relativeId: 'r', role: 'madre', inverseRole: 'hijo' });
        expect(guarantorPayload({})).toEqual({ guarantorId: null });
        expect(guarantorPayload({ guarantorId: 'g' })).toEqual({ guarantorId: 'g' });
    });
});
