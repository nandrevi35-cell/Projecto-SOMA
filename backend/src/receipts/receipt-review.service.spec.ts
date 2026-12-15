import { NotFoundException } from '@nestjs/common';
import { ReceiptReviewService } from './receipt-review.service';

function makeDb(rows: any[], rowCount?: number) {
    return { query: jest.fn().mockResolvedValue({ rows, rowCount: rowCount ?? rows.length }) } as any;
}

function makeAllocation(overrides: any = {}, multiOverrides: any = {}) {
    return {
        buildAllocation: jest.fn().mockResolvedValue({
            allocations: [{ chargeId: 'charge-1', amount: 20.5, fine: 0 }],
            leftoverAmount: 0,
            fullyCoveredChargeIds: ['charge-1'],
            partiallyCoveredChargeId: null,
            strategy: 'exact_match',
            ...overrides,
        }),
        buildAllocationForCandidates: jest.fn().mockResolvedValue({
            allocations: [],
            leftoverAmount: 0,
            fullyCoveredChargeIds: [],
            partiallyCoveredChargeId: null,
            strategy: 'none',
            ...multiOverrides,
        }),
    } as any;
}

function makeAutoApply(outcome: any = { applied: true, voucherId: 'voucher-1' }) {
    return {
        tryApply: jest.fn().mockResolvedValue(outcome),
        isVerifiedGroupDestination: jest.fn().mockResolvedValue(false),
        requestReview: jest.fn().mockImplementation((_, reason) => Promise.resolve({ applied: false, reason })),
    } as any;
}

function makePhoneResolution(matches: any[] = []) {
    return { findByPhone: jest.fn().mockResolvedValue(matches) } as any;
}

describe('ReceiptReviewService', () => {
    it('lista las decisiones recientes con el límite pedido', async () => {
        const db = makeDb([{ intake_id: 'intake-1' }]);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

        const result = await service.listRecent(10);

        expect(result).toEqual([{ intake_id: 'intake-1' }]);
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('LIMIT $1'), [10]);
    });

    it('getHealthMetrics agrega los conteos por desenlace y los mapea a número, en dos ventanas', async () => {
        const db = makeDb([{ ingested: '10', auto_applied: '6', manual: '2', pending: '1', unidentified: '1', duplicates: '3', unreadable: '0' }]);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

        const health = await service.getHealthMetrics();

        expect(health.last7d).toEqual({ ingested: 10, autoApplied: 6, manual: 2, pending: 1, unidentified: 1, duplicates: 3, notReceipts: 0, unreadable: 0, allocationReview: 0, operational: 0, systemFailures: 0 });
        expect(health.last24h.ingested).toBe(10);
        expect(typeof health.last7d.autoApplied).toBe('number');
        // Dos consultas: una por ventana (24h y 7d), cada una con su intervalo bindeado.
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('$1::interval'), ['1 day']);
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('$1::interval'), ['7 days']);
    });

    it('getCalibration calcula coverage y la exactitud de la propuesta vs la decisión humana', async () => {
        const db = {
            query: jest.fn().mockImplementation((sql: string) => {
                if (sql.includes('actual_allocations')) {
                    return Promise.resolve({
                        rows: [
                            // eligible + acierta: exact_match, propuesta = asignación real
                            { allocation_strategy: 'exact_match', leftover_amount: '0', proposed_allocations: [{ chargeId: 'c1', amount: 20, fine: 0 }], actual_allocations: [{ chargeId: 'c1', amount: 20 }] },
                            // eligible + NO acierta: el humano lo asignó a otro cargo
                            { allocation_strategy: 'exact_match', leftover_amount: '0', proposed_allocations: [{ chargeId: 'c2', amount: 10, fine: 0 }], actual_allocations: [{ chargeId: 'c3', amount: 10 }] },
                            // no elegible: sequential_fill con sobrante (ambiguo)
                            { allocation_strategy: 'sequential_fill', leftover_amount: '5', proposed_allocations: [{ chargeId: 'c4', amount: 15, fine: 0 }], actual_allocations: [{ chargeId: 'c4', amount: 15 }] },
                        ],
                    });
                }
                // funnel
                return Promise.resolve({ rows: [{ auto_applied: '8', manual: '4' }] });
            }),
        } as any;
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

        const cal = await service.getCalibration(90);

        expect(cal.resolved).toBe(12);
        expect(cal.coverage).toBeCloseTo(8 / 12, 6);
        expect(cal.proposalAccuracy).toEqual({ eligible: 2, matched: 1, rate: 0.5 });
    });

    it('devuelve la ruta y el mimetype de la imagen de un intake existente', async () => {
        const db = makeDb([{ image_path: '/app/storage/receipts/2026-07-06/x.jpg', mimetype: 'image/jpeg' }]);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

        const result = await service.getImagePath('intake-1');

        expect(result).toEqual({ imagePath: '/app/storage/receipts/2026-07-06/x.jpg', mimetype: 'image/jpeg' });
    });

    it('lanza NotFoundException si el intake no existe', async () => {
        const db = makeDb([]);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

        await expect(service.getImagePath('no-existe')).rejects.toThrow(NotFoundException);
    });

    describe('listPendingForGroup', () => {
        it('mapea las filas a PendingReceiptSummary', async () => {
            const db = makeDb([
                { matched_user_id: 'user-1', intake_id: 'intake-1', confidence_score: '0.9500', parsed_amount: '20.50', receipt_type: 'app_screenshot' },
            ]);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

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
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

            const result = await service.getPendingForMember('group-1', 'user-1');

            expect(result).toEqual([]);
        });

        it('re-parsea el texto crudo guardado y recalcula la asignación en vivo con el monto extraído', async () => {
            const db = makeDb([
                { raw_ocr_text: RECEIPT_TEXT, intake_id: 'intake-1', image_path: '/app/storage/receipts/2026-07-06/x.jpg' },
            ]);
            const allocation = makeAllocation();
            const service = new ReceiptReviewService(db, allocation, makeAutoApply(), makePhoneResolution());

            const result = await service.getPendingForMember('group-1', 'user-1');

            expect(allocation.buildAllocation).toHaveBeenCalledWith('user-1', 'group-1', 20.5, expect.any(Date));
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

        /* eslint-disable @typescript-eslint/no-unsafe-argument -- dobles any, como el resto del archivo */
        // docs/ocr-banco-de-pruebas.md: caso real del 14 dic 2026, recibo térmico de $106.50
        // leído $106.80 en la primera lectura y $106.50 en la segunda.
        it('no precarga un monto en el que las dos lecturas no coinciden, ni propone reparto', async () => {
            const db = makeDb([
                { raw_ocr_text: RECEIPT_TEXT, amount_second_reading: 20.8, intake_id: 'intake-1', image_path: '/x.jpg' },
            ]);
            const allocation = makeAllocation();
            const service = new ReceiptReviewService(db, allocation, makeAutoApply(), makePhoneResolution());

            const [detail] = await service.getPendingForMember('group-1', 'user-1');

            expect(detail.parsed.amount).toBeNull();
            expect(detail.parsed.amountReadings).toEqual([20.5, 20.8]);
            expect(allocation.buildAllocation).not.toHaveBeenCalled();
            expect(detail.allocation.strategy).toBe('none');
        });

        it('precarga el monto cuando las dos lecturas coinciden (o el comprobante es anterior a la doble lectura)', async () => {
            for (const amount_second_reading of [20.5, null]) {
                const db = makeDb([{ raw_ocr_text: RECEIPT_TEXT, amount_second_reading, intake_id: 'intake-1', image_path: '/x.jpg' }]);
                const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());
                const [detail] = await service.getPendingForMember('group-1', 'user-1');
                expect(detail.parsed.amount).toBe(20.5);
                expect(detail.parsed.amountReadings).toBeUndefined();
            }
        });

        it('no muestra una fecha con un año imposible leído por el OCR', async () => {
            const text = RECEIPT_TEXT.replace('El 06 de julio de 2026', 'El 06 de julio de 2094');
            const db = makeDb([{ raw_ocr_text: text, intake_id: 'intake-1', image_path: '/x.jpg', received_at: new Date('2026-07-06T15:00:00Z') }]);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());
            const [detail] = await service.getPendingForMember('group-1', 'user-1');
            expect(detail.parsed.date).toBeNull();
        });

        /* eslint-enable @typescript-eslint/no-unsafe-argument */
        it('muestra separado el pago actual del líder y el remanente familiar, sin anticipar cuotas', async () => {
            const text200 = RECEIPT_TEXT.replace('$ 20,50', '$ 200,00');
            const db = makeDb([{ raw_ocr_text: text200, intake_id: 'intake-familia', image_path: '/x.jpg', phone: '593999999999' }]);
            const allocation = makeAllocation(
                { strategy: 'sequential_fill', allocations: [{ chargeId: 'lider-hoy', amount: 130, fine: 0 }], leftoverAmount: 70, fullyCoveredChargeIds: ['lider-hoy'] },
                { strategy: 'exact_match', allocations: [{ chargeId: 'familia-hoy', userId: 'hija', amount: 70, fine: 0 }], leftoverAmount: 0, fullyCoveredChargeIds: ['familia-hoy'] },
            );
            const phoneResolution = makePhoneResolution([{
                userId: 'lider', groupId: 'group-1', formalDependentUserIds: ['hija'],
            }]);
            const service = new ReceiptReviewService(db, allocation, makeAutoApply(), phoneResolution);

            const [receipt] = await service.getPendingForMember('group-1', 'lider');

            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(['hija'], 'group-1', 70, expect.any(Date), undefined);
            expect(receipt.allocation.allocations).toEqual([
                { chargeId: 'lider-hoy', amount: 130, fine: 0, userId: 'lider' },
                { chargeId: 'familia-hoy', userId: 'hija', amount: 70, fine: 0 },
            ]);
            expect(receipt.allocation.familyBreakdown).toEqual({ leaderCurrent: 130, familyCurrent: 70, unassigned: 0 });
        });

        it('no llama a buildAllocation si no se pudo extraer un monto del texto', async () => {
            const db = makeDb([
                { raw_ocr_text: 'texto sin ningún monto reconocible', intake_id: 'intake-1', image_path: '/x.jpg' },
            ]);
            const allocation = makeAllocation();
            const service = new ReceiptReviewService(db, allocation, makeAutoApply(), makePhoneResolution());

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
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

            const result = await service.getPendingForMember('group-1', 'user-1');

            expect(result.map(r => r.intakeId)).toEqual(['intake-viejo', 'intake-nuevo']);
            expect(db.query).toHaveBeenCalledWith(expect.stringContaining('ORDER BY i.received_at ASC'), ['group-1', 'user-1']);
        });
    });

    describe('dismissIntake', () => {
        it('marca el intake como descartado y devuelve true cuando afecta una fila', async () => {
            const db = makeDb([], 1);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

            const result = await service.dismissIntake('intake-1', 'admin', 'Duplicado');

            expect(result).toBe(true);
            expect(db.query).toHaveBeenCalledWith(
                expect.stringContaining('dismissed_at = NOW()'),
                ['intake-1', 'admin', 'Duplicado'],
            );
        });

        it('devuelve false si el intake ya estaba resuelto o descartado (no afecta ninguna fila)', async () => {
            const db = makeDb([], 0);
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

            const result = await service.dismissIntake('intake-1', 'admin', 'Duplicado');

            expect(result).toBe(false);
        });
    });

    it('guarda la conclusión humana y un evento de auditoría en una sola sentencia', async () => {
        const db = makeDb([{ id: 'event-1' }], 1);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());
        expect(await service.reviewDiagnosis('intake-1', 'admin-1', 'unsupported_format', 'El monto se ve en la imagen')).toBe(true);
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO receipt_diagnostic_events'), [
            'intake-1', 'unsupported_format', 'El monto se ve en la imagen', 'admin-1',
        ]);
    });

    it('permite reprocesar un intake abierto aunque el fallo haya ocurrido antes de guardar una decisión', async () => {
        const db = makeDb([{ '?column?': 1 }]);
        const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());
        expect(await service.canRetryProcessing('intake-1')).toBe(true);
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining("voucher_id IS NULL AND dismissed_at IS NULL"), ['intake-1']);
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

        it('retries an own contribution by the configured receiver without selecting charges after the original reception', async () => {
            const receivedAt = new Date('2026-10-31T19:17:23Z');
            const text = RECEIPT_TEXT_FIXED.replace('06 de julio', '02 de noviembre') + '\nCuenta destino: ***0824';
            const db = makeDb([{ matched_user_id: 'nixon', matched_group_id: 'group-1', raw_ocr_text: text, phone: '593999999999', received_at: receivedAt }]);
            const autoApply = makeAutoApply();
            autoApply.isVerifiedGroupDestination.mockResolvedValue(true);
            const allocation = makeAllocation();
            const phones = makePhoneResolution([{ userId: 'nixon', groupId: 'group-1', firstName: 'Nixon', lastName: 'Andrade', dependents: [] }]);
            const service = new ReceiptReviewService(db, allocation, autoApply, phones);
            expect(await service.retryAutoApply('intake-1')).toEqual({ applied: true, voucherId: 'voucher-1' });
            expect(allocation.buildAllocation).toHaveBeenCalledWith('nixon', 'group-1', 80, receivedAt);
            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ userId: 'nixon', receiptDate: '2026-11-02', receivedAt }));
            expect(autoApply.requestReview).not.toHaveBeenCalled();
        });

        it('re-parsea el texto guardado con el parser actual y reintenta tryApply con el resultado', async () => {
            const db = makeDb([
                { matched_user_id: 'user-1', matched_group_id: 'group-1', raw_ocr_text: RECEIPT_TEXT_FIXED },
            ]);
            const allocation = makeAllocation();
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-nuevo' });
            const service = new ReceiptReviewService(db, allocation, autoApply, makePhoneResolution());

            const result = await service.retryAutoApply('intake-1');

            expect(allocation.buildAllocation).toHaveBeenCalledWith('user-1', 'group-1', 80, expect.any(Date));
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
            const service = new ReceiptReviewService(db, makeAllocation(), makeAutoApply(), makePhoneResolution());

            await expect(service.retryAutoApply('intake-1')).rejects.toThrow(NotFoundException);
        });

        it('no llama a tryApply si el texto guardado no tiene ningún monto extraíble', async () => {
            const db = makeDb([
                { matched_user_id: 'user-1', matched_group_id: 'group-1', raw_ocr_text: 'texto sin monto' },
            ]);
            const autoApply = makeAutoApply();
            const service = new ReceiptReviewService(db, makeAllocation(), autoApply, makePhoneResolution());

            const result = await service.retryAutoApply('intake-1');

            expect(autoApply.tryApply).not.toHaveBeenCalled();
            expect(result).toEqual({ applied: false, reason: 'no_amount_parsed' });
        });

        it('si sobra dinero del líder, aplica el remanente a un dependiente formal (Carolina Vera + Ismael)', async () => {
            const RECEIPT_TEXT_41 = [
                'BANCO PICHINCHA',
                '¡Transferencia exitosa!',
                '$ 41.00',
                'A Andrade Velez Nixon Josue',
                'El 06 de julio de 2026',
                'De Andrade Velez Nixon Josue',
                'N co comprobarie 26139426',
            ].join('\n');
            const db = makeDb([
                { matched_user_id: 'carolina', matched_group_id: 'group-1', raw_ocr_text: RECEIPT_TEXT_41, phone: '593999999999' },
            ]);
            const allocation = makeAllocation(
                { strategy: 'sequential_fill', allocations: [{ chargeId: 'carolina-aporte', amount: 20.5, fine: 0 }], leftoverAmount: 20.5, fullyCoveredChargeIds: ['carolina-aporte'], partiallyCoveredChargeId: null },
                {
                    strategy: 'exact_match',
                    allocations: [
                        { chargeId: 'ismael-aporte', userId: 'ismael', amount: 20.5, fine: 0 },
                    ],
                    fullyCoveredChargeIds: ['ismael-aporte'],
                },
            );
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-nuevo' });
            const phoneResolution = makePhoneResolution([
                { userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null, dependentUserIds: ['ismael'], formalDependentUserIds: ['ismael'], dependents: [{ userId: 'ismael', firstName: 'Ismael' }] },
            ]);
            const service = new ReceiptReviewService(db, allocation, autoApply, phoneResolution);

            const result = await service.retryAutoApply('intake-1');

            expect(phoneResolution.findByPhone).toHaveBeenCalledWith('593999999999');
            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(['ismael'], 'group-1', 20.5, expect.any(Date), undefined);
            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({
                candidateUserIds: ['carolina', 'ismael'],
                familyResidualDependentIds: ['ismael'],
                allocationResult: expect.objectContaining({ strategy: 'exact_match' }),
            }));
            expect(result).toEqual({ applied: true, voucherId: 'voucher-nuevo' });
        });

        it('si el pago propio ya calza exacto, comprueba la dirección pero no consulta cargos de dependientes', async () => {
            const db = makeDb([
                { matched_user_id: 'user-1', matched_group_id: 'group-1', raw_ocr_text: RECEIPT_TEXT_FIXED, phone: '593999999999' },
            ]);
            const allocation = makeAllocation();
            const phoneResolution = makePhoneResolution([{ userId: 'user-1', groupId: 'group-1', firstName: 'Otro', lastName: 'Socio', dependents: [] }]);
            const service = new ReceiptReviewService(db, allocation, makeAutoApply(), phoneResolution);

            await service.retryAutoApply('intake-1');

            expect(phoneResolution.findByPhone).toHaveBeenCalledWith('593999999999');
            expect(allocation.buildAllocationForCandidates).not.toHaveBeenCalled();
        });

        it('detiene un reintento si el teléfono ya no identifica al socio original', async () => {
            const db = makeDb([{ matched_user_id: 'user-1', matched_group_id: 'group-1', raw_ocr_text: RECEIPT_TEXT_FIXED, phone: '593999999999' }]);
            const autoApply = makeAutoApply();
            const service = new ReceiptReviewService(db, makeAllocation(), autoApply, makePhoneResolution());
            expect(await service.retryAutoApply('intake-1')).toEqual({ applied: false, reason: 'identity_changed' });
            expect(autoApply.tryApply).not.toHaveBeenCalled();
        });

        it('un reintento tampoco convierte un desembolso reenviado en pago entrante', async () => {
            const db = makeDb([{ matched_user_id: 'user-1', matched_group_id: 'group-1', raw_ocr_text: RECEIPT_TEXT_FIXED, phone: '593999999999' }]);
            const autoApply = makeAutoApply();
            const phoneResolution = makePhoneResolution([{ userId: 'user-1', groupId: 'group-1', firstName: 'Nixon', lastName: 'Andrade', dependents: [] }]);
            const service = new ReceiptReviewService(db, makeAllocation(), autoApply, phoneResolution);
            expect(await service.retryAutoApply('intake-1')).toEqual({ applied: false, reason: 'reversed_direction' });
            expect(autoApply.tryApply).not.toHaveBeenCalled();
        });

        it('si el caption guardado menciona a un dependiente específico, restringe la búsqueda a ese/esos', async () => {
            const RECEIPT_TEXT_41 = [
                'BANCO PICHINCHA',
                '¡Transferencia exitosa!',
                '$ 41.00',
                'A Andrade Velez Nixon Josue',
                'El 06 de julio de 2026',
                'De Andrade Velez Nixon Josue',
                'N co comprobarie 26139426',
            ].join('\n');
            const db = makeDb([
                { matched_user_id: 'carolina', matched_group_id: 'group-1', raw_ocr_text: RECEIPT_TEXT_41, phone: '593999999999', caption: 'la de Ismael va incluida' },
            ]);
            const allocation = makeAllocation(
                { strategy: 'sequential_fill', allocations: [], fullyCoveredChargeIds: [], partiallyCoveredChargeId: 'charge-1' },
                { strategy: 'exact_match', allocations: [], fullyCoveredChargeIds: [] },
            );
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-nuevo' });
            const phoneResolution = makePhoneResolution([
                {
                    userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null,
                    dependentUserIds: ['ismael', 'kevin'],
                    dependents: [{ userId: 'ismael', firstName: 'Ismael' }, { userId: 'kevin', firstName: 'Kevin' }],
                },
            ]);
            const service = new ReceiptReviewService(db, allocation, autoApply, phoneResolution);

            await service.retryAutoApply('intake-1');

            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(['carolina', 'ismael'], 'group-1', 41, expect.any(Date));
        });

        it('si no hay caption pero llegó un mensaje de texto suelto correlacionado (ver getContextText), también lo usa', async () => {
            const RECEIPT_TEXT_41 = [
                'BANCO PICHINCHA',
                '¡Transferencia exitosa!',
                '$ 41.00',
                'A Andrade Velez Nixon Josue',
                'El 06 de julio de 2026',
                'De Andrade Velez Nixon Josue',
                'N co comprobarie 26139426',
            ].join('\n');
            const query = jest.fn().mockImplementation((sql: string) => {
                if (sql.includes('FROM whatsapp_text_messages')) {
                    return Promise.resolve({ rows: [{ text: 'la de Ismael va incluida' }] });
                }
                return Promise.resolve({
                    rows: [{
                        matched_user_id: 'carolina', matched_group_id: 'group-1', raw_ocr_text: RECEIPT_TEXT_41,
                        phone: '593999999999', caption: null, received_at: '2026-07-08T04:00:00.000Z',
                    }],
                });
            });
            const db = { query } as any;
            const allocation = makeAllocation(
                { strategy: 'sequential_fill', allocations: [], fullyCoveredChargeIds: [], partiallyCoveredChargeId: 'charge-1' },
                { strategy: 'exact_match', allocations: [], fullyCoveredChargeIds: [] },
            );
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-nuevo' });
            const phoneResolution = makePhoneResolution([
                {
                    userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null,
                    dependentUserIds: ['ismael', 'kevin'],
                    dependents: [{ userId: 'ismael', firstName: 'Ismael' }, { userId: 'kevin', firstName: 'Kevin' }],
                },
            ]);
            const service = new ReceiptReviewService(db, allocation, autoApply, phoneResolution);

            await service.retryAutoApply('intake-1');

            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(['carolina', 'ismael'], 'group-1', 41, expect.any(Date));
        });
    });
});

describe('ReceiptReviewService.dismissIntake — aviso al socio', () => {
    const setup = (promised: boolean) => {
        const query = jest.fn((sql: string) => {
            if (sql.includes('WITH updated AS')) return Promise.resolve({ rows: [{ id: 'event-1' }], rowCount: 1 });
            if (sql.includes("receipt_key IN ('review:'")) return Promise.resolve({ rows: promised
                ? [{ group_id: 'g', user_id: 'u', phone: '0999999999', first_name: 'Ana', group_name: 'Ahorro', parsed_amount: '25.00' }]
                : [] });
            if (sql.includes('INSERT INTO notification_logs')) return Promise.resolve({ rows: [{ id: 'log-1' }] });
            return Promise.reject(new Error(sql));
        });
        const queue = { enqueue: jest.fn().mockResolvedValue(true) };
        const service = new ReceiptReviewService({ query } as never, makeAllocation() as never, makeAutoApply() as never, makePhoneResolution() as never, queue as never);
        return { query, queue, service };
    };
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    it('si al socio se le prometió una respuesta, le avisa con el motivo', async () => {
        const { service, queue, query } = setup(true);
        expect(await service.dismissIntake('intake-1', 'admin', 'No corresponde a este grupo')).toBe(true);
        await flush();
        expect(queue.enqueue).toHaveBeenCalledWith('0999999999', expect.stringContaining('Motivo: No corresponde a este grupo.'), expect.any(Function), expect.objectContaining({ logIds: ['log-1'] }));
        expect(query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT (receipt_key)'), expect.arrayContaining(['dismissed:intake-1']));
    });

    it('si nunca se le prometió nada, no le escribe', async () => {
        const { service, queue } = setup(false);
        await service.dismissIntake('intake-1', 'admin', 'Duplicado');
        await flush();
        expect(queue.enqueue).not.toHaveBeenCalled();
    });
});

describe('ReceiptReviewService — el grupo se vuelve a elegir al reintentar (caso del 14 dic)', () => {
    const text = [
        'BANCO PICHINCHA', '¡Transferencia exitosa!', '$ 525.00', 'A Andrade Velez Nixon Josue',
        'El 14 de diciembre de 2026', 'De Perez Lopez Ana Maria', 'N. de comprobante 192539999',
    ].join('\n');
    const receivedAt = new Date('2026-12-14T23:30:00Z');
    const intakeRow = {
        matched_user_id: 'ana-27', matched_group_id: 'g27', raw_ocr_text: text, phone: '593981111111', caption: null,
        received_at: receivedAt, chat_jid: '120363387500918221@g.us', chosen_group_id: 'g27', group_choice_source: 'pending', second_reading: 525,
    };
    const matches = [
        { userId: 'ana-26', groupId: 'g26', firstName: 'Ana', lastName: 'Perez', dependents: [] },
        { userId: 'ana-27', groupId: 'g27', firstName: 'Ana', lastName: 'Perez', dependents: [] },
    ];
    const exact = { allocations: [{ chargeId: 'cap', amount: 505.5, fine: 0 }, { chargeId: 'int', amount: 19.5, fine: 0 }], leftoverAmount: 0, fullyCoveredChargeIds: ['cap', 'int'], partiallyCoveredChargeId: null, strategy: 'exact_match' };
    const none = { allocations: [], leftoverAmount: 525, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' };

    function make(choice: { groupId: string; source: string } | null) {
        const query = jest.fn((sql: string) => {
            if (sql.includes('JOIN whatsapp_receipt_intakes i ON i.id = d.intake_id')) return Promise.resolve({ rows: [intakeRow] });
            if (sql.includes('auto_apply_reason = ANY')) return Promise.resolve({ rows: [{ id: 'intake-1' }] });
            return Promise.resolve({ rows: [] });
        });
        const allocation = {
            buildAllocation: jest.fn((_user: string, group: string) => Promise.resolve(group === 'g26' ? exact : none)),
            buildAllocationForCandidates: jest.fn().mockResolvedValue(none),
        };
        const autoApply = makeAutoApply() as unknown as { tryApply: jest.Mock };
        const groupChoice = { resolve: jest.fn().mockResolvedValue(choice) };
        const service = new ReceiptReviewService({ query } as never, allocation as never, autoApply as never, makePhoneResolution(matches) as never, undefined, groupChoice as never);
        return { service, query, allocation, autoApply, groupChoice };
    }
    const groupUpdates = (query: jest.Mock) => (query.mock.calls as unknown as Array<[string, unknown[]]>)
        .filter(([sql]) => sql.includes('SET matched_user_id = $2, matched_group_id = $3'));

    it('«Reintentar» pasa el comprobante al grupo donde ahora calza y lo registra', async () => {
        const { service, query, autoApply, groupChoice } = make({ groupId: 'g26', source: 'exact' });
        expect(await service.retryAutoApply('intake-1')).toEqual({ applied: true, voucherId: 'voucher-1' });
        expect(groupChoice.resolve).toHaveBeenCalledWith(expect.objectContaining({ id: 'intake-1', group_choice_source: 'pending' }), matches, 525, expect.any(Date));
        expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ userId: 'ana-26', groupId: 'g26', amount: 525, amountConfirmed: true }));
        expect(groupUpdates(query)[0][1]).toEqual(['intake-1', 'ana-26', 'g26']);
    });

    it('la reevaluación automática registra solo lo que ahora calza exacto', async () => {
        const { service, autoApply } = make({ groupId: 'g26', source: 'exact' });
        expect(await service.reevaluatePending()).toBe(1);
        expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ groupId: 'g26' }));
    });

    it('si sigue sin calzar, la reevaluación no escribe nada ni intenta registrar', async () => {
        const { service, query, autoApply } = make(null);
        expect(await service.reevaluatePending()).toBe(0);
        expect(autoApply.tryApply).not.toHaveBeenCalled();
        expect(groupUpdates(query)).toEqual([]);
        expect((query.mock.calls as unknown as Array<[string]>).some(([sql]) => sql.includes('receipt_diagnostic_events'))).toBe(false);
    });

    it('si la segunda lectura del monto no coincidió, el reintento no lo da por confirmado', async () => {
        const { service, autoApply } = make({ groupId: 'g26', source: 'exact' });
        intakeRow.second_reading = 525.3;
        try {
            await service.retryAutoApply('intake-1');
            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ amountConfirmed: false }));
        } finally {
            intakeRow.second_reading = 525;
        }
    });
});
