import { NotFoundException } from '@nestjs/common';
import { ReceiptReviewService } from './receipt-review.service';

function makeDb(rows: any[], rowCount?: number) {
    return { query: jest.fn().mockResolvedValue({ rows, rowCount: rowCount ?? rows.length }) } as any;
}

function makeAllocation(overrides: any = {}) {
    return {
        buildAllocation: jest.fn().mockResolvedValue({
            allocations: [{ chargeId: 'charge-1', amount: 20.5, fine: 0 }],
            leftoverAmount: 0,
            fullyCoveredChargeIds: ['charge-1'],
            partiallyCoveredChargeId: null,
            strategy: 'exact_match',
            ...overrides,
        }),
    } as any;
}

function makeAutoApply(outcome: any = { applied: true, voucherId: 'voucher-1' }) {
    return { tryApply: jest.fn().mockResolvedValue(outcome) } as any;
}

describe('ReceiptReviewService', () => {
    it('lista las decisiones recientes con el límite pedido', async () => {
        const db = makeDb([{ intake_id: 'intake-1' }]);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

        const result = await service.listRecent(10);

        expect(result).toEqual([{ intake_id: 'intake-1' }]);
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('LIMIT $1'), [10]);
    });

    it('devuelve la ruta y el mimetype de la imagen de un intake existente', async () => {
        const db = makeDb([{ image_path: '/app/storage/receipts/2026-07-06/x.jpg', mimetype: 'image/jpeg' }]);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

        const result = await service.getImagePath('intake-1');

        expect(result).toEqual({ imagePath: '/app/storage/receipts/2026-07-06/x.jpg', mimetype: 'image/jpeg' });
    });

    it('lanza NotFoundException si el intake no existe', async () => {
        const db = makeDb([]);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

        await expect(service.getImagePath('no-existe')).rejects.toThrow(NotFoundException);
    });

    describe('listPendingForGroup', () => {
        it('mapea las filas a PendingReceiptSummary', async () => {
            const db = makeDb([
                { matched_user_id: 'user-1', intake_id: 'intake-1', confidence_score: '0.9500', parsed_amount: '20.50', receipt_type: 'app_screenshot' },
            ]);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

            const result = await service.listPendingForGroup('group-1');

            expect(result).toEqual([
                { userId: 'user-1', intakeId: 'intake-1', confidenceScore: 0.95, parsedAmount: 20.5, receiptType: 'app_screenshot' },
            ]);
            expect(db.query).toHaveBeenCalledWith(expect.stringContaining('voucher_id IS NULL'), ['group-1']);
        });
    });

    describe('getPendingForMember', () => {
        const RECEIPT_TEXT = [
            'BANCO PICHINCHA',
            '¡Transferencia exitosa!',
            '$ 20,50',
            'A Andrade Velez Nixon Josue',
            'El 06 de julio de 2026',
            'De Andrade Leones Jenny Maribel',
            'N. de comprobante',
            '40000001',
        ].join('\n');

        it('devuelve un array vacío si no hay ningún intake sin resolver para ese miembro', async () => {
            const db = makeDb([]);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

            const result = await service.getPendingForMember('group-1', 'user-1');

            expect(result).toEqual([]);
        });

        it('re-parsea el texto crudo guardado y recalcula la asignación en vivo con el monto extraído', async () => {
            const db = makeDb([
                { raw_ocr_text: RECEIPT_TEXT, intake_id: 'intake-1', image_path: '/app/storage/receipts/2026-07-06/x.jpg' },
            ]);
            const allocation = makeAllocation();
            const service = new ReceiptReviewService(db, allocation, makeAutoApply());

            const result = await service.getPendingForMember('group-1', 'user-1');

            expect(allocation.buildAllocation).toHaveBeenCalledWith('user-1', 'group-1', 20.5);
            expect(result).toHaveLength(1);
            expect(result[0]).toMatchObject({
                intakeId: 'intake-1',
                imagePath: '/app/storage/receipts/2026-07-06/x.jpg',
                parsed: {
                    amount: 20.5,
                    bankName: 'Banco Pichincha',
                    transactionId: '40000001',
                    destinationName: 'Andrade Velez Nixon Josue',
                    originName: 'Andrade Leones Jenny Maribel',
                },
                allocation: {
                    strategy: 'exact_match',
                    leftoverAmount: 0,
                },
            });
        });

        it('no llama a buildAllocation si no se pudo extraer un monto del texto', async () => {
            const db = makeDb([
                { raw_ocr_text: 'texto sin ningún monto reconocible', intake_id: 'intake-1', image_path: '/x.jpg' },
            ]);
            const allocation = makeAllocation();
            const service = new ReceiptReviewService(db, allocation, makeAutoApply());

            const result = await service.getPendingForMember('group-1', 'user-1');

            expect(allocation.buildAllocation).not.toHaveBeenCalled();
            expect(result[0].allocation.strategy).toBe('none');
            expect(result[0].parsed.amount).toBeNull();
        });

        it('devuelve TODOS los comprobantes sin resolver del miembro, no solo el más reciente', async () => {
            const db = makeDb([
                { raw_ocr_text: RECEIPT_TEXT, intake_id: 'intake-viejo', image_path: '/x1.jpg' },
                { raw_ocr_text: RECEIPT_TEXT, intake_id: 'intake-nuevo', image_path: '/x2.jpg' },
            ]);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

            const result = await service.getPendingForMember('group-1', 'user-1');

            expect(result.map(r => r.intakeId)).toEqual(['intake-viejo', 'intake-nuevo']);
            expect(db.query).toHaveBeenCalledWith(expect.stringContaining('ORDER BY i.received_at ASC'), ['group-1', 'user-1']);
        });
    });

    describe('dismissIntake', () => {
        it('marca el intake como descartado y devuelve true cuando afecta una fila', async () => {
            const db = makeDb([], 1);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

            const result = await service.dismissIntake('intake-1', 'admin', 'Duplicado');

            expect(result).toBe(true);
            expect(db.query).toHaveBeenCalledWith(
                expect.stringContaining('dismissed_at = NOW()'),
                ['intake-1', 'admin', 'Duplicado'],
            );
        });

        it('devuelve false si el intake ya estaba resuelto o descartado (no afecta ninguna fila)', async () => {
            const db = makeDb([], 0);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

            const result = await service.dismissIntake('intake-1', 'admin', 'Duplicado');

            expect(result).toBe(false);
        });
    });

    describe('retryAutoApply', () => {
        const RECEIPT_TEXT_FIXED = [
            'BANCO PICHINCHA',
            '¡Transferencia exitosa!',
            '$ 80.00',
            'A Andrade Velez Nixon Josue',
            'El 06 de julio de 2026',
            'De Andrade Velez Nixon Josue',
            'N co comprobarie 26139426',
        ].join('\n');

        it('re-parsea el texto guardado con el parser actual y reintenta tryApply con el resultado', async () => {
            const db = makeDb([
                { matched_user_id: 'user-1', matched_group_id: 'group-1', raw_ocr_text: RECEIPT_TEXT_FIXED },
            ]);
            const allocation = makeAllocation();
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-nuevo' });
            const service = new ReceiptReviewService(db, allocation, autoApply);

            const result = await service.retryAutoApply('intake-1');

            expect(allocation.buildAllocation).toHaveBeenCalledWith('user-1', 'group-1', 80);
            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({
                intakeId: 'intake-1',
                userId: 'user-1',
                groupId: 'group-1',
                amount: 80,
                transactionId: '26139426',
            }));
            expect(result).toEqual({ applied: true, voucherId: 'voucher-nuevo' });
        });

        it('lanza NotFoundException si el intake ya no está pendiente (resuelto, descartado o ambiguo)', async () => {
            const db = makeDb([]);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply());

            await expect(service.retryAutoApply('intake-1')).rejects.toThrow(NotFoundException);
        });

        it('no llama a tryApply si el texto guardado no tiene ningún monto extraíble', async () => {
            const db = makeDb([
                { matched_user_id: 'user-1', matched_group_id: 'group-1', raw_ocr_text: 'texto sin monto' },
            ]);
            const autoApply = makeAutoApply();
            const service = new ReceiptReviewService(db, makeAllocation(), autoApply);

            const result = await service.retryAutoApply('intake-1');

            expect(autoApply.tryApply).not.toHaveBeenCalled();
            expect(result).toEqual({ applied: false, reason: 'no_amount_parsed' });
        });
    });
});
