import { ShadowModeService } from './shadow-mode.service';

const SAMPLE_RECEIPT_TEXT = `
BANCO PICHINCHA
¡Transferencia exitosa!
$ 20,50
A Andrade Velez Nixon Josue
El 06 de julio de 2026
De Andrade Leones Jenny Maribel
N. de comprobante
40000001
`;

function makeDb(intakeRows: any[]) {
    const query = jest.fn().mockImplementation((sql: string) => {
        if (sql.includes('FROM whatsapp_receipt_intakes')) {
            return Promise.resolve({ rows: intakeRows });
        }
        if (sql.includes('INSERT INTO shadow_voucher_decisions')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('UPDATE whatsapp_receipt_intakes')) {
            return Promise.resolve({ rows: [] });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

function makeCollaborators(overrides: Partial<{ matches: any[]; allocationResult: any }> = {}) {
    const ocr = { extractText: jest.fn().mockResolvedValue(SAMPLE_RECEIPT_TEXT) };
    const phoneResolution = { findByPhone: jest.fn().mockResolvedValue(overrides.matches ?? []) };
    const allocation = {
        buildAllocation: jest.fn().mockResolvedValue(
            overrides.allocationResult ?? {
                allocations: [{ chargeId: 'charge-1', amount: 20.5, fine: 0 }],
                leftoverAmount: 0,
                fullyCoveredChargeIds: ['charge-1'],
                partiallyCoveredChargeId: null,
                strategy: 'exact_match',
            },
        ),
    };
    return { ocr, phoneResolution, allocation };
}

describe('ShadowModeService.processIntake', () => {
    it('no hace nada si el intake ya fue procesado o no existe', async () => {
        const db = makeDb([]); // el SELECT ... AND processed_at IS NULL no devuelve filas
        const { ocr, phoneResolution, allocation } = makeCollaborators();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any);

        await service.processIntake('intake-1');

        expect(ocr.extractText).not.toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledTimes(1); // solo el SELECT, nada más
    });

    it('propone una asignación cuando el teléfono resuelve a exactamente un miembro', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/app/storage/receipts/x.jpg' }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            matches: [{ userId: 'user-1', groupId: 'group-1', firstName: 'Jenny', lastName: 'Andrade', familyHeadId: null, dependentUserIds: [] }],
        });
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any);

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).toHaveBeenCalledWith('user-1', 'group-1', 20.5);

        const insertCall = db.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO shadow_voucher_decisions'));
        expect(insertCall).toBeDefined();
        const params = insertCall[1];
        expect(params[0]).toBe('intake-1'); // intake_id
        expect(params[1]).toBe(1); // phone_match_count
        expect(params[2]).toBe('user-1'); // matched_user_id
        expect(params[3]).toBe('group-1'); // matched_group_id
        expect(params[6]).toBe(20.5); // parsed_amount
        expect(params[10]).toBe('exact_match'); // allocation_strategy

        const updateCall = db.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes'));
        expect(updateCall).toBeDefined();
        expect(updateCall[1]).toEqual(['intake-1']);
    });

    it('no propone ninguna asignación si el teléfono no resuelve a ningún miembro', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593000000000', image_path: '/x.jpg' }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({ matches: [] });
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any);

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).not.toHaveBeenCalled();

        const insertCall = db.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO shadow_voucher_decisions'));
        const params = insertCall[1];
        expect(params[1]).toBe(0); // phone_match_count
        expect(params[2]).toBeNull(); // matched_user_id
        expect(params[10]).toBeNull(); // allocation_strategy
    });

    it('no propone ninguna asignación si el teléfono es ambiguo (más de un miembro)', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            matches: [
                { userId: 'user-1', groupId: 'group-1', firstName: 'A', lastName: 'B', familyHeadId: null, dependentUserIds: [] },
                { userId: 'user-1', groupId: 'group-2', firstName: 'A', lastName: 'B', familyHeadId: null, dependentUserIds: [] },
            ],
        });
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any);

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).not.toHaveBeenCalled();

        const insertCall = db.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO shadow_voucher_decisions'));
        expect(insertCall[1][1]).toBe(2); // phone_match_count
    });

    it('no propone asignación si no se pudo extraer un monto del comprobante, aunque el teléfono resuelva bien', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }]);
        const { phoneResolution, allocation } = makeCollaborators({
            matches: [{ userId: 'user-1', groupId: 'group-1', firstName: 'A', lastName: 'B', familyHeadId: null, dependentUserIds: [] }],
        });
        const ocr = { extractText: jest.fn().mockResolvedValue('texto sin ningún monto reconocible') };
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any);

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).not.toHaveBeenCalled();
    });
});
