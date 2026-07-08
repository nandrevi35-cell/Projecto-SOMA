import { PhoneResolutionService, toLocalEcuadorPhone } from './phone-resolution.service';

describe('toLocalEcuadorPhone', () => {
    it('convierte formato internacional (593 + 9 dígitos) a formato local (0 + 9 dígitos)', () => {
        expect(toLocalEcuadorPhone('593999999999')).toBe('0999999999');
    });

    it('deja sin cambios un número que ya está en formato local', () => {
        expect(toLocalEcuadorPhone('0999999999')).toBe('0999999999');
    });

    it('ignora símbolos y espacios antes de normalizar (+593 99 999 9999)', () => {
        expect(toLocalEcuadorPhone('+593 99 999 9999')).toBe('0999999999');
    });

    it('devuelve vacío para un valor vacío', () => {
        expect(toLocalEcuadorPhone('')).toBe('');
    });
});

function makeDb(matchRows: any[], dependentsByGroupUser: Record<string, any[]> = {}) {
    const query = jest.fn((sql: string, params?: any[]) => {
        if (sql.includes('gm.family_head_id = $2')) {
            const key = `${params![0]}:${params![1]}`;
            return Promise.resolve({ rows: dependentsByGroupUser[key] || [] });
        }
        if (sql.includes('FROM group_members gm')) {
            return Promise.resolve({ rows: matchRows });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

describe('PhoneResolutionService.findByPhone', () => {
    it('devuelve un arreglo vacío si ningún usuario tiene ese teléfono', async () => {
        const service = new PhoneResolutionService(makeDb([]));

        const result = await service.findByPhone('593999999999');

        expect(result).toEqual([]);
    });

    it('resuelve un único match sin dependientes', async () => {
        const db = makeDb([
            { group_id: 'group-1', user_id: 'user-1', family_head_id: null, first_name: 'Jenny', second_name: 'Andrade' },
        ]);
        const service = new PhoneResolutionService(db);

        const result = await service.findByPhone('593999999999');

        expect(result).toEqual([
            {
                userId: 'user-1',
                groupId: 'group-1',
                firstName: 'Jenny',
                lastName: 'Andrade',
                familyHeadId: null,
                dependentUserIds: [],
                dependents: [],
            },
        ]);
    });

    it('incluye los dependientes (id y nombre) cuyo family_head_id es el usuario encontrado', async () => {
        const db = makeDb(
            [{ group_id: 'group-1', user_id: 'user-1', family_head_id: null, first_name: 'Jenny', second_name: 'Andrade' }],
            { 'group-1:user-1': [{ user_id: 'dep-1', first_name: 'Ismael' }, { user_id: 'dep-2', first_name: 'Kevin' }] },
        );
        const service = new PhoneResolutionService(db);

        const result = await service.findByPhone('593999999999');

        expect(result[0].dependentUserIds).toEqual(['dep-1', 'dep-2']);
        expect(result[0].dependents).toEqual([
            { userId: 'dep-1', firstName: 'Ismael' },
            { userId: 'dep-2', firstName: 'Kevin' },
        ]);
    });

    it('devuelve múltiples matches si el mismo teléfono pertenece a más de un grupo (caso ambiguo)', async () => {
        const db = makeDb([
            { group_id: 'group-1', user_id: 'user-1', family_head_id: null, first_name: 'Jenny', second_name: 'Andrade' },
            { group_id: 'group-2', user_id: 'user-1', family_head_id: null, first_name: 'Jenny', second_name: 'Andrade' },
        ]);
        const service = new PhoneResolutionService(db);

        const result = await service.findByPhone('593999999999');

        expect(result).toHaveLength(2);
        expect(result.map((m) => m.groupId)).toEqual(['group-1', 'group-2']);
    });

    it('devuelve un arreglo vacío para un teléfono vacío, sin consultar la base de datos', async () => {
        const db = makeDb([]);
        const service = new PhoneResolutionService(db);

        const result = await service.findByPhone('');

        expect(result).toEqual([]);
        expect(db.query).not.toHaveBeenCalled();
    });
});
