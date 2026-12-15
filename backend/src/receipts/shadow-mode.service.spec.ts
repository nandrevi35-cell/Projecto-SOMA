import { parseReceiptText } from '../charges/receipt-parser';
import type { ReceiptGroupChoiceService } from './receipt-group-choice.service';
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

// Lo que devuelve OcrService.extractReceipt: el texto y una segunda lectura del monto que,
// salvo que la prueba diga otra cosa, coincide con la primera.
function ocrReading(text: string, amountCheck?: number | null) {
    return { text, amountCheck: amountCheck === undefined ? parseReceiptText(text).amount ?? null : amountCheck };
}

function makeDb(intakeRows: any[], overrides: Partial<{ userFirstName: string; userLastName: string; failureHistoryRows: any[]; followUpTextRows: any[]; equivalentIntakeRows: any[]; cycleYear: number }> = {}) {
    const query = jest.fn().mockImplementation((sql: string) => {
        if (sql.includes('SET processing_lease_until')) return Promise.resolve({ rows:intakeRows.map(row=>({...row,processing_attempts:1})) });
        if (sql.includes('FROM whatsapp_text_messages')) {
            return Promise.resolve({ rows: overrides.followUpTextRows ?? [] });
        }
        if (sql.includes('JOIN shadow_voucher_decisions d') && sql.includes('parsed_transaction_id')) {
            return Promise.resolve({ rows: overrides.equivalentIntakeRows ?? [] });
        }
        if (sql.includes('FROM whatsapp_receipt_intakes')) {
            return Promise.resolve({ rows: intakeRows });
        }
        if (sql.includes('INSERT INTO shadow_voucher_decisions')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('UPDATE shadow_voucher_decisions') || sql.includes('INSERT INTO receipt_diagnostic_events')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('UPDATE whatsapp_receipt_intakes')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('FROM users WHERE id')) {
            return Promise.resolve({ rows: [{ first_name: overrides.userFirstName ?? 'Jenny', second_name: overrides.userLastName ?? 'Andrade' }] });
        }
        if (sql.includes('FROM shadow_voucher_decisions d')) {
            return Promise.resolve({ rows: overrides.failureHistoryRows ?? [] });
        }
        if (sql.includes('INSERT INTO notification_logs')) {
            return Promise.resolve({ rows: [{ id: 'log-1' }] });
        }
        if (sql.includes('SELECT capital_books FROM savings_groups')) {
            // Los grupos de ejemplo siguen la regla de siempre: con bolsas desde 2027.
            return Promise.resolve({ rows: [{ capital_books: (overrides.cycleYear ?? 2026) >= 2027 }] });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

function makeNotificationQueue() {
    return { enqueue: jest.fn() } as any;
}

function makeHumanization() {
    return { getResponse: jest.fn().mockReturnValue({ text: 'mock', delaySeconds: 15, type: 'receipt_processing_failed' }) } as any;
}

function makeAutoApply(outcome: { applied: boolean; reason?: string; voucherId?: string } = { applied: false, reason: 'missing_transaction_id' }) {
    return {
        tryApply: jest.fn().mockResolvedValue(outcome),
        tryApplyExtraSavings: jest.fn().mockResolvedValue(outcome),
        isVerifiedGroupDestination: jest.fn().mockResolvedValue(false),
        requestReview: jest.fn().mockImplementation((_, reason) => Promise.resolve({ applied: false, reason })),
    } as any;
}

function makeGroupChoice() {
    return { resolve: jest.fn().mockResolvedValue(null), ask: jest.fn().mockResolvedValue(false) } as unknown as ReceiptGroupChoiceService;
}

function makeGroups(adminPhones: string[] = []) {
    return { getGroupAdminPhones: jest.fn().mockResolvedValue(adminPhones) } as any;
}

function makeCollaborators(overrides: Partial<{ matches: any[]; allocationResult: any; multiAllocationResult: any; receiptText: string }> = {}) {
    const ocr = { extractReceipt: jest.fn().mockResolvedValue(ocrReading(overrides.receiptText ?? SAMPLE_RECEIPT_TEXT)) };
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
        buildAllocationForCandidates: jest.fn().mockResolvedValue(
            overrides.multiAllocationResult ?? {
                allocations: [],
                leftoverAmount: 20.5,
                fullyCoveredChargeIds: [],
                partiallyCoveredChargeId: null,
                strategy: 'none',
            },
        ),
    };
    return { ocr, phoneResolution, allocation };
}

describe('ShadowModeService.processIntake', () => {
    // Fase 2 del ahorro extra (docs/ahorro-extra.md §4.4).
    describe('ahorro extra por WhatsApp', () => {
        const member = [{ userId: 'ana', groupId: 'group-2027', firstName: 'Ana', lastName: 'Pérez', dependents: [] }];
        type Spy = jest.Mock;
        const run = async (caption: string, cycleYear: number) => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', caption, received_at: new Date('2027-03-20T15:00:00Z') }], { cycleYear }) as unknown as { query: Spy };
            const collaborators = makeCollaborators({ matches: member });
            const autoApply = makeAutoApply({ applied: true, voucherId: 'v-1' }) as unknown as { tryApply: Spy; tryApplyExtraSavings: Spy; requestReview: Spy };
            const args = [db, collaborators.ocr, collaborators.phoneResolution, collaborators.allocation, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice()];
            const service = new ShadowModeService(...(args as unknown as ConstructorParameters<typeof ShadowModeService>));
            await service.processIntake('intake-1');
            return { autoApply, allocation: collaborators.allocation as { buildAllocation: Spy }, db };
        };

        it('en un grupo 2027, "ahorro extra" registra el comprobante completo como depósito', async () => {
            const { autoApply, allocation, db } = await run('mi ahorro extra', 2027);
            expect(autoApply.tryApplyExtraSavings).toHaveBeenCalledWith(expect.objectContaining({ userId: 'ana', groupId: 'group-2027', amount: 20.5, transactionId: '40000001' }));
            expect(autoApply.tryApply).not.toHaveBeenCalled();
            expect(allocation.buildAllocation).not.toHaveBeenCalled();
            expect(db.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO shadow_voucher_decisions'), expect.arrayContaining(['extra_savings']));
        });

        it('un mensaje mixto va a revisión sin registrar nada', async () => {
            const { autoApply } = await run('la cuota y el resto ahorro extra', 2027);
            expect(autoApply.requestReview).toHaveBeenCalledWith(expect.objectContaining({ userId: 'ana' }), 'extra_savings_mixed');
            expect(autoApply.tryApplyExtraSavings).not.toHaveBeenCalled();
            expect(autoApply.tryApply).not.toHaveBeenCalled();
        });

        it('en un grupo 2026 el texto no cambia nada: sigue el reparto normal', async () => {
            const { autoApply, allocation } = await run('mi ahorro extra', 2026);
            expect(autoApply.tryApplyExtraSavings).not.toHaveBeenCalled();
            expect(allocation.buildAllocation).toHaveBeenCalled();
        });
    });

    it('accepts the receiver account holder paying their own contribution when the group destination is verified', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', received_at: new Date('2026-10-10T19:17:23Z') }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            receiptText: SAMPLE_RECEIPT_TEXT.replace('De Andrade Leones Jenny Maribel', 'De Andrade Velez Nixon Josue') + '\nCuenta destino: ***0824',
            matches: [{ userId: 'nixon', groupId: 'group-1', firstName: 'Nixon', lastName: 'Andrade', dependents: [] }],
        });
        const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-1' });
        autoApply.isVerifiedGroupDestination.mockResolvedValue(true);
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());
        await service.processIntake('intake-1');
        expect(autoApply.isVerifiedGroupDestination).toHaveBeenCalledWith('group-1', expect.objectContaining({ destinationAccount: '***0824' }));
        expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ userId: 'nixon', groupId: 'group-1' }));
        expect(autoApply.requestReview).not.toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE shadow_voucher_decisions SET diagnosis'), expect.arrayContaining([expect.stringContaining('auto_applied')]));
    });

    it('uses a group explicitly attached to the receipt without choosing another membership', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', caption: '#grupo:ciclo-2027', received_at: new Date() }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), makeAutoApply(), makeGroups(), makeGroupChoice());
        await service.processIntake('intake-1');
        expect(phoneResolution.findByPhone).toHaveBeenCalledWith('593999999999', 'ciclo-2027');
        expect(allocation.buildAllocation).not.toHaveBeenCalled();
    });
    it('does not allocate when a receipt names two different groups', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', caption: '#grupo:uno #grupo:dos', received_at: new Date() }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), makeAutoApply(), makeGroups(), makeGroupChoice());
        await service.processIntake('intake-1');
        expect(phoneResolution.findByPhone).not.toHaveBeenCalled();
        expect(allocation.buildAllocation).not.toHaveBeenCalled();
    });

    it('usa una aclaración explícita de cuota para resolver un importe exacto ambiguo', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', caption: 'Mi cuota de $20.50', received_at: new Date() }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            matches: [{ userId: 'user-1', groupId: 'group-1', firstName: 'Jenny', lastName: 'Andrade', dependents: [] }],
            allocationResult: {
                allocations: [{ chargeId: 'cuota-1', amount: 20.5, fine: 0 }],
                leftoverAmount: 0, fullyCoveredChargeIds: ['cuota-1'], partiallyCoveredChargeId: null,
                strategy: 'exact_match', ambiguousExactMatch: true,
            },
            multiAllocationResult: {
                allocations: [{ chargeId: 'cuota-1', userId: 'user-1', amount: 20.5, fine: 0 }],
                leftoverAmount: 0, fullyCoveredChargeIds: ['cuota-1'], partiallyCoveredChargeId: null,
                strategy: 'exact_match', ambiguousExactMatch: false,
            },
        });
        const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-1' });
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(
            ['user-1'], 'group-1', 20.5, expect.any(Date), undefined, { 'user-1': ['fee'] },
        );
        expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({
            typeFilterByUser: { 'user-1': ['fee'] },
            allocationResult: expect.objectContaining({ ambiguousExactMatch: false }),
        }));
    });

    it('conserva una captura no bancaria para revisión sin alertarla como pago', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/app/storage/receipts/x.jpg' }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            receiptText: 'Resumen de estadísticas\n17 julio 2026\nTotal $805.64',
            matches: [{ userId: 'user-1', groupId: 'group-1', firstName: 'Jenny', lastName: 'Andrade', dependents: [] }],
        });
        const autoApply = makeAutoApply();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(autoApply.tryApply).not.toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledWith(
            expect.stringContaining('UPDATE shadow_voucher_decisions SET diagnosis'),
            expect.arrayContaining(['document_unverified']),
        );
        expect(db.query).toHaveBeenCalledWith(
            expect.stringContaining('INSERT INTO shadow_voucher_decisions'),
            expect.any(Array),
        );
    });

/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/unbound-method -- mismos dobles `any` que el resto del archivo */
    // docs/comprobantes-que-no-son-pago.md: caso real del 7 dic 2026.
    it('descarta sola una captura de la app de SOMA: sin revisión, sin preguntar el grupo y sin avisar a nadie', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/app/storage/receipts/x.jpg' }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            receiptText: 'Ingresa tus credenciales para acceder a\ntu cuenta.\nUSUARIO O CÉDULA\n0900000000\nCONTRASEÑA ¿Olvidaste tu contraseña?\nDebes verificar tu número de\nWhatsApp primero.\nIniciar Sesión >',
            matches: [
                { userId: 'user-1', groupId: 'group-1', firstName: 'Jenny', lastName: 'Andrade', dependents: [] },
                { userId: 'user-1', groupId: 'group-2', firstName: 'Jenny', lastName: 'Andrade', dependents: [] },
            ],
        });
        const queue = makeNotificationQueue();
        const autoApply = makeAutoApply();
        const groupChoice = makeGroupChoice();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, queue, makeHumanization(), autoApply, makeGroups(), groupChoice);

        await service.processIntake('intake-1');

        expect(db.query).toHaveBeenCalledWith(
            expect.stringContaining("dismissed_by = 'auto'"),
            ['intake-1', expect.stringContaining('No es un comprobante')],
        );
        expect(autoApply.tryApply).not.toHaveBeenCalled();
        expect(autoApply.requestReview).not.toHaveBeenCalled();
        expect(groupChoice.ask).not.toHaveBeenCalled();
        expect(queue.enqueue).not.toHaveBeenCalled();
        expect(allocation.buildAllocation).not.toHaveBeenCalled();
    });

/* eslint-enable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/unbound-method */
    it('no avisa de un supuesto error OCR si la imagen tampoco contiene monto ni señales de pago', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/app/storage/receipts/x.jpg' }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            receiptText: 'Captura de conversación\nHola, buenos días',
            matches: [{ userId: 'user-1', groupId: 'group-1', firstName: 'Jenny', lastName: 'Andrade', dependents: [] }],
        });
        const queue = makeNotificationQueue();
        const autoApply = makeAutoApply();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, queue, makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(autoApply.tryApply).not.toHaveBeenCalled();
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('no hace nada si el intake ya fue procesado o no existe', async () => {
        const db = makeDb([]); // el SELECT ... AND processed_at IS NULL no devuelve filas
        const { ocr, phoneResolution, allocation } = makeCollaborators();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), makeAutoApply(), makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(ocr.extractReceipt).not.toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledTimes(1); // solo el SELECT, nada más
    });

    it('propone una asignación cuando el teléfono resuelve a exactamente un miembro, e intenta auto-aplicar', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/app/storage/receipts/x.jpg' }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            matches: [{ userId: 'user-1', groupId: 'group-1', firstName: 'Jenny', lastName: 'Andrade', familyHeadId: null, dependentUserIds: [] }],
        });
        const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-1' });
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).toHaveBeenCalledWith('user-1', 'group-1', 20.5, expect.any(Date));
        expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({
            intakeId: 'intake-1',
            userId: 'user-1',
            groupId: 'group-1',
            amount: 20.5,
            transactionId: '40000001',
        }));

        const insertCall = db.query.mock.calls.filter(([sql]: [string]) => sql.includes('INSERT INTO shadow_voucher_decisions')).at(-1);
        expect(insertCall).toBeDefined();
        const params = insertCall[1];
        expect(params[0]).toBe('intake-1'); // intake_id
        expect(params[1]).toBe(1); // phone_match_count
        expect(params[2]).toBe('user-1'); // matched_user_id
        expect(params[3]).toBe('group-1'); // matched_group_id
        expect(params[6]).toBe(20.5); // parsed_amount
        expect(params[10]).toBe('exact_match'); // allocation_strategy

        const updateCall = db.query.mock.calls.find(([sql]: [string]) => sql.includes('SET processed_at = NOW()'));
        expect(updateCall).toBeDefined();
        expect(updateCall[1]).toEqual(['intake-1']);
    });

    describe('reenvío del mismo comprobante (mismo N.º, banco y monto) con una copia pendiente', () => {
        type Calls = Array<[string, unknown[]]>;
        const member = [{ userId: 'user-1', groupId: 'group-1', firstName: 'Jenny', lastName: 'Andrade', familyHeadId: null, dependentUserIds: [] }];
        const setup = (outcome: { applied: boolean; reason?: string; voucherId?: string }, allocationResult?: unknown) => {
            const db = makeDb(
                [{ id: 'intake-2', phone: '593999999999', image_path: '/app/storage/receipts/x.jpg' }],
                { equivalentIntakeRows: [{ id: 'intake-1' }] },
            ) as unknown as { query: jest.Mock };
            const c = makeCollaborators(allocationResult ? { matches: member, allocationResult } : { matches: member }) as unknown as { ocr: never; phoneResolution: never; allocation: never };
            const autoApply = makeAutoApply(outcome) as unknown as { tryApply: jest.Mock };
            const service = new ShadowModeService(db as never, c.ocr, c.phoneResolution, c.allocation, makeNotificationQueue() as never,
                makeHumanization() as never, autoApply as never, makeGroups() as never, makeGroupChoice());
            const calls = () => db.query.mock.calls as unknown as Calls;
            return { service, autoApply, calls };
        };
        const param = (params: unknown[], i: number) => (typeof params[i] === 'string' ? params[i] : '');

        it('si no calza exacto, lo descarta antes de auto-aplicarlo, sin tocar vouchers ni cargos', async () => {
            const { service, autoApply, calls } = setup({ applied: true, voucherId: 'should-not-exist' },
                { allocations: [], leftoverAmount: 20.5, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'sequential_fill' });

            await service.processIntake('intake-2');

            expect(autoApply.tryApply).not.toHaveBeenCalled();
            const updateCall = calls().find(([sql]) => sql.includes("dismissed_by = 'auto'") && !sql.includes('i.id <> $1'));
            expect(updateCall?.[1]).toEqual(['intake-2', 'Reenvío duplicado del comprobante intake-1']);
        });

        it('si ESTA copia calza exacto y se registra, descarta la copia vieja pendiente y no esta (caso real del 14 dic)', async () => {
            const { service, autoApply, calls } = setup({ applied: true, voucherId: 'voucher-1' });

            await service.processIntake('intake-2');

            expect(autoApply.tryApply).toHaveBeenCalledTimes(1);
            const superseded = calls().find(([, params]) => param(params, 5).startsWith('Reemplazado por el reenvío intake-2'));
            expect(superseded?.[0]).toContain('i.id <> $1');
            expect(calls().some(([, params]) => param(params, 1) === 'Reenvío duplicado del comprobante intake-1')).toBe(false);
        });

        it('si calza exacto pero no pasa las compuertas, se descarta esta copia como antes', async () => {
            const { service, calls } = setup({ applied: false, reason: 'date_out_of_range' });

            await service.processIntake('intake-2');

            expect(calls().some(([, params]) => param(params, 1) === 'Reenvío duplicado del comprobante intake-1')).toBe(true);
            expect(calls().some(([, params]) => param(params, 5).startsWith('Reemplazado'))).toBe(false);
        });
    });

    it('no trata como pago entrante un comprobante con la dirección invertida (el remitente de WhatsApp es el DESTINATARIO de la plata, ej. desembolso de préstamo reenviado)', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/app/storage/receipts/x.jpg' }]);
        const reversedText = `
BANCO PICHINCHA
¡Transferencia exitosa!
$ 399.59
A Ponce Mendoza Johanna Elizabeth
El 17 de julio de 2026
De Andrade Velez Nixon Josue
N. de comprobante
9098249
`;
        const { ocr, phoneResolution, allocation } = makeCollaborators({
            matches: [{ userId: 'johanna-1', groupId: 'group-1', firstName: 'Johanna', lastName: 'Ponce', familyHeadId: null, dependentUserIds: [] }],
            receiptText: reversedText,
        });
        const autoApply = makeAutoApply();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).not.toHaveBeenCalled();
        expect(autoApply.tryApply).not.toHaveBeenCalled();

        const insertCall = db.query.mock.calls.filter(([sql]: [string]) => sql.includes('INSERT INTO shadow_voucher_decisions')).at(-1);
        expect(insertCall).toBeDefined();
        const params = insertCall[1];
        expect(params[2]).toBe('johanna-1'); // identidad conservada para revisión y aviso
        expect(params[3]).toBe('group-1');
        expect(autoApply.requestReview).toHaveBeenCalledWith(expect.objectContaining({ userId: 'johanna-1', amount: 399.59 }), 'reversed_direction');
        expect(params[10]).toBeNull(); // allocation_strategy
    });

    it('no propone ninguna asignación si el teléfono no resuelve a ningún miembro', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593000000000', image_path: '/x.jpg' }]);
        const { ocr, phoneResolution, allocation } = makeCollaborators({ matches: [] });
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), makeAutoApply(), makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).not.toHaveBeenCalled();

        const insertCall = db.query.mock.calls.filter(([sql]: [string]) => sql.includes('INSERT INTO shadow_voucher_decisions')).at(-1);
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
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), makeAutoApply(), makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).not.toHaveBeenCalled();

        const insertCall = db.query.mock.calls.filter(([sql]: [string]) => sql.includes('INSERT INTO shadow_voucher_decisions')).at(-1);
        expect(insertCall[1][1]).toBe(2); // phone_match_count
    });

    it('no propone asignación si no se pudo extraer un monto del comprobante, aunque el teléfono resuelva bien', async () => {
        const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }]);
        const { phoneResolution, allocation } = makeCollaborators({
            matches: [{ userId: 'user-1', groupId: 'group-1', firstName: 'A', lastName: 'B', familyHeadId: null, dependentUserIds: [] }],
        });
        const ocr = { extractReceipt: jest.fn().mockResolvedValue(ocrReading('texto sin ningún monto reconocible')) };
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), makeAutoApply(), makeGroups(), makeGroupChoice());

        await service.processIntake('intake-1');

        expect(allocation.buildAllocation).not.toHaveBeenCalled();
    });

    describe('comprobante que puede incluir la cuota de un dependiente', () => {
        it('si el pago propio ya calza exacto, NO intenta sumar cargos de dependientes', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }]);
            const { ocr, phoneResolution, allocation } = makeCollaborators({
                matches: [{ userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null, dependentUserIds: ['ismael'], dependents: [{ userId: 'ismael', firstName: 'Ismael' }] }],
            });
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-1' });
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(allocation.buildAllocationForCandidates).not.toHaveBeenCalled();
            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ candidateUserIds: ['carolina'] }));
        });

        it('prioriza al dependiente nombrado aunque el jefe tenga un match propio exacto', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', caption: 'incluye la cuota de Ismael' }]);
            const { ocr, phoneResolution, allocation } = makeCollaborators({
                matches: [{ userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null, dependentUserIds: ['ismael'], dependents: [{ userId: 'ismael', firstName: 'Ismael' }] }],
                multiAllocationResult: {
                    allocations: [{ chargeId: 'ismael-aporte', userId: 'ismael', amount: 20.5, fine: 0 }],
                    leftoverAmount: 0, fullyCoveredChargeIds: ['ismael-aporte'], partiallyCoveredChargeId: null, strategy: 'exact_match',
                },
            });
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-1' });
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(
                ['carolina', 'ismael'], 'group-1', 20.5, expect.any(Date), undefined, { ismael: ['fee'] },
            );
            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ candidateUserIds: ['carolina', 'ismael'] }));
        });

        it('si sobran fondos del líder, busca el remanente en dependientes formales', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }]);
            const { ocr, phoneResolution, allocation } = makeCollaborators({
                matches: [{ userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null, dependentUserIds: ['ismael'], formalDependentUserIds: ['ismael'], dependents: [{ userId: 'ismael', firstName: 'Ismael' }] }],
                allocationResult: { allocations: [{ chargeId: 'carolina-aporte', amount: 10, fine: 0 }], leftoverAmount: 10.5, fullyCoveredChargeIds: ['carolina-aporte'], partiallyCoveredChargeId: null, strategy: 'sequential_fill' },
                multiAllocationResult: {
                    allocations: [
                        { chargeId: 'ismael-aporte', userId: 'ismael', amount: 10.5, fine: 0 },
                    ],
                    leftoverAmount: 0,
                    fullyCoveredChargeIds: ['ismael-aporte'],
                    partiallyCoveredChargeId: null,
                    strategy: 'exact_match',
                },
            });
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-1' });
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(['ismael'], 'group-1', 10.5, expect.any(Date), undefined);
            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({
                candidateUserIds: ['carolina', 'ismael'],
                familyResidualDependentIds: ['ismael'],
                allocationResult: expect.objectContaining({ strategy: 'exact_match' }),
            }));
        });

        it('si tampoco calza sumando dependientes, no fuerza nada -- queda como estrategia sin match (escala igual que antes)', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }]);
            const { ocr, phoneResolution, allocation } = makeCollaborators({
                matches: [{ userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null, dependentUserIds: ['ismael'], dependents: [{ userId: 'ismael', firstName: 'Ismael' }] }],
                allocationResult: { allocations: [], leftoverAmount: 20.5, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' },
                multiAllocationResult: { allocations: [], leftoverAmount: 20.5, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' },
            });
            const autoApply = makeAutoApply({ applied: false, reason: 'strategy_not_exact_match' });
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ candidateUserIds: ['carolina'] }));
        });

        it('si el caption menciona a uno de varios dependientes por nombre, restringe la búsqueda a ese/esos', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', caption: 'esto incluye la parte de Ismael también' }]);
            const { ocr, phoneResolution, allocation } = makeCollaborators({
                matches: [{
                    userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null,
                    dependentUserIds: ['ismael', 'kevin'],
                    dependents: [{ userId: 'ismael', firstName: 'Ismael' }, { userId: 'kevin', firstName: 'Kevin' }],
                }],
                allocationResult: { allocations: [], leftoverAmount: 20.5, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' },
                multiAllocationResult: {
                    allocations: [
                        { chargeId: 'carolina-aporte', userId: 'carolina', amount: 20.5, fine: 0 },
                        { chargeId: 'ismael-aporte', userId: 'ismael', amount: 20.5, fine: 0 },
                    ],
                    leftoverAmount: 0,
                    fullyCoveredChargeIds: ['carolina-aporte', 'ismael-aporte'],
                    partiallyCoveredChargeId: null,
                    strategy: 'exact_match',
                },
            });
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-1' });
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            // Nunca incluye a Kevin en la búsqueda -- el caption solo mencionó a Ismael.
            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(['carolina', 'ismael'], 'group-1', 20.5, expect.any(Date));
        });

        it('sin caption ni vínculo formal, no atribuye un sobrante a quienes solo comparten teléfono', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', caption: 'gracias' }]);
            const { ocr, phoneResolution, allocation } = makeCollaborators({
                matches: [{
                    userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null,
                    dependentUserIds: ['ismael', 'kevin'],
                    dependents: [{ userId: 'ismael', firstName: 'Ismael' }, { userId: 'kevin', firstName: 'Kevin' }],
                }],
                allocationResult: { allocations: [], leftoverAmount: 20.5, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' },
            });
            const autoApply = makeAutoApply({ applied: false, reason: 'strategy_not_exact_match' });
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(allocation.buildAllocationForCandidates).not.toHaveBeenCalled();
            expect(autoApply.tryApply).toHaveBeenCalledWith(expect.objectContaining({ candidateUserIds: ['carolina'] }));
        });

        it('si no hay caption pero SÍ un mensaje de texto suelto correlacionado que menciona a un dependiente, también restringe la búsqueda', async () => {
            const db = makeDb(
                [{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', caption: null, received_at: '2026-07-08T04:00:00.000Z' }],
                { followUpTextRows: [{ text: 'la de Ismael va incluida ahí' }] },
            );
            const { ocr, phoneResolution, allocation } = makeCollaborators({
                matches: [{
                    userId: 'carolina', groupId: 'group-1', firstName: 'Carolina', lastName: 'Vera', familyHeadId: null,
                    dependentUserIds: ['ismael', 'kevin'],
                    dependents: [{ userId: 'ismael', firstName: 'Ismael' }, { userId: 'kevin', firstName: 'Kevin' }],
                }],
                allocationResult: { allocations: [], leftoverAmount: 20.5, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' },
                multiAllocationResult: {
                    allocations: [
                        { chargeId: 'carolina-aporte', userId: 'carolina', amount: 20.5, fine: 0 },
                        { chargeId: 'ismael-aporte', userId: 'ismael', amount: 20.5, fine: 0 },
                    ],
                    leftoverAmount: 0,
                    fullyCoveredChargeIds: ['carolina-aporte', 'ismael-aporte'],
                    partiallyCoveredChargeId: null,
                    strategy: 'exact_match',
                },
            });
            const autoApply = makeAutoApply({ applied: true, voucherId: 'voucher-1' });
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), autoApply, makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(['carolina', 'ismael'], 'group-1', 20.5, expect.any(Date));
        });
    });

    describe('notificación de falla de procesamiento', () => {
        const failedOcrMatches = [{ userId: 'user-1', groupId: 'group-1', firstName: 'A', lastName: 'B', familyHeadId: null, dependentUserIds: [] }];
        const failedOcrText = 'Comprobante de transferencia\ntexto sin ningún monto reconocible';

        it('avisa "reenvía el comprobante" (no escala) en la 1ra falla de OCR, cuando el teléfono resuelve a un único miembro', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }], { failureHistoryRows: [] });
            const { phoneResolution, allocation } = makeCollaborators({ matches: failedOcrMatches });
            const ocr = { extractReceipt: jest.fn().mockResolvedValue(ocrReading(failedOcrText)) };
            const notificationQueue = makeNotificationQueue();
            const humanization = makeHumanization();
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, notificationQueue, humanization, makeAutoApply(), makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(humanization.getResponse).toHaveBeenCalledWith('receipt_processing_failed', { firstName: 'Jenny' });
            expect(notificationQueue.enqueue).toHaveBeenCalledWith('593999999999', 'mock', expect.any(Function), expect.objectContaining({ priority: 'high', delaySeconds: 15 }));
        });

        it('solo avisa a un administrador (nada al socio) si ya hubo una falla previa de OCR para ese teléfono', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }], {
                failureHistoryRows: [{ parsed_amount: null, voucher_id: null }],
            });
            const { phoneResolution, allocation } = makeCollaborators({ matches: failedOcrMatches });
            const ocr = { extractReceipt: jest.fn().mockResolvedValue(ocrReading(failedOcrText)) };
            const humanization = makeHumanization();
            const notificationQueue = makeNotificationQueue();
            const groups = makeGroups(['0991234567']);
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, notificationQueue, humanization, makeAutoApply(), groups, makeGroupChoice());

            await service.processIntake('intake-1');

            // Solo al administrador: al socio no se le escribe «Comprobante en revisión».
            expect(humanization.getResponse).not.toHaveBeenCalled();
            expect(groups.getGroupAdminPhones).toHaveBeenCalledWith('group-1');
            expect(notificationQueue.enqueue).toHaveBeenCalledTimes(1);
            expect(notificationQueue.enqueue).toHaveBeenCalledWith('0991234567', expect.stringContaining('Jenny'), expect.any(Function), expect.objectContaining({ priority: 'high' }));
        });

        it('no escala si la falla previa quedó cortada por un comprobante ya registrado con éxito', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }], {
                failureHistoryRows: [{ parsed_amount: null, voucher_id: 'voucher-viejo' }],
            });
            const { phoneResolution, allocation } = makeCollaborators({ matches: failedOcrMatches });
            const ocr = { extractReceipt: jest.fn().mockResolvedValue(ocrReading(failedOcrText)) };
            const humanization = makeHumanization();
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), humanization, makeAutoApply(), makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(humanization.getResponse).toHaveBeenCalledWith('receipt_processing_failed', { firstName: 'Jenny' });
        });

        it('también avisa a quien está en dos grupos (antes no recibía ninguna respuesta)', async () => {
            const db: unknown = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg' }], { failureHistoryRows: [] });
            const twoGroups = [...failedOcrMatches, { ...failedOcrMatches[0], groupId: 'group-2' }];
            const { phoneResolution, allocation } = makeCollaborators({ matches: twoGroups }) as { phoneResolution: unknown; allocation: unknown };
            const ocr = { extractReceipt: jest.fn().mockResolvedValue(ocrReading(failedOcrText)) };
            const notificationQueue = makeNotificationQueue() as { enqueue: jest.Mock };
            const humanization = makeHumanization() as { getResponse: jest.Mock };
            const service = new ShadowModeService(db as never, ocr as never, phoneResolution as never, allocation as never, notificationQueue as never, humanization, makeAutoApply() as never, makeGroups() as never, makeGroupChoice());

            await service.processIntake('intake-1');

            expect(humanization.getResponse).toHaveBeenCalledWith('receipt_processing_failed', { firstName: 'Jenny' });
            expect(notificationQueue.enqueue).toHaveBeenCalledWith('593999999999', 'mock', expect.any(Function), expect.objectContaining({ priority: 'high' }));
        });

        it('pone visto al comprobante de un socio; al de un número desconocido no', async () => {
            for (const known of [true, false]) {
                const db: unknown = makeDb([{ id: 'intake-1', phone: '593999999999', image_path: '/x.jpg', message_id: 'MSG-1', chat_jid: '173641568391207@lid' }], { failureHistoryRows: [] });
                const { phoneResolution, allocation } = makeCollaborators({ matches: known ? failedOcrMatches : [] }) as { phoneResolution: unknown; allocation: unknown };
                const ocr = { extractReceipt: jest.fn().mockResolvedValue(ocrReading(failedOcrText)) };
                const whatsapp = { markAsRead: jest.fn().mockResolvedValue(true) };
                const service = new ShadowModeService(db as never, ocr as never, phoneResolution as never, allocation as never, makeNotificationQueue() as never,
                    makeHumanization() as never, makeAutoApply() as never, makeGroups() as never, makeGroupChoice(), undefined, whatsapp as never);

                await service.processIntake('intake-1');

                if (known) expect(whatsapp.markAsRead).toHaveBeenCalledWith('173641568391207@lid', 'MSG-1');
                else expect(whatsapp.markAsRead).not.toHaveBeenCalled();
            }
        });

        it('no notifica nada si el teléfono no matchea a ningún miembro (sin identidad clara a quién avisar)', async () => {
            const db = makeDb([{ id: 'intake-1', phone: '593000000000', image_path: '/x.jpg' }]);
            const { phoneResolution, allocation } = makeCollaborators({ matches: [] });
            const ocr = { extractReceipt: jest.fn().mockResolvedValue(ocrReading(failedOcrText)) };
            const notificationQueue = makeNotificationQueue();
            const humanization = makeHumanization();
            const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, notificationQueue, humanization, makeAutoApply(), makeGroups(), makeGroupChoice());

            await service.processIntake('intake-1');

            expect(humanization.getResponse).not.toHaveBeenCalled();
            expect(notificationQueue.enqueue).not.toHaveBeenCalled();
        });
    });
});

describe('ShadowModeService.reconcileUnprocessedIntakes (recuperación de intakes atascados)', () => {
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    function makeService(intakeRows: any[]) {
        const db = makeDb(intakeRows);
        const { ocr, phoneResolution, allocation } = makeCollaborators();
        const service = new ShadowModeService(db, ocr as any, phoneResolution as any, allocation as any, makeNotificationQueue(), makeHumanization(), makeAutoApply(), makeGroups(), makeGroupChoice());
        return service;
    }

    it('reprocesa cada intake que quedó sin procesar', async () => {
        const service = makeService([{ id: 'intake-a' }, { id: 'intake-b' }]);
        const spy = jest.spyOn(service, 'processIntake').mockResolvedValue();

        await service.reconcileCron();

        expect(spy).toHaveBeenCalledWith('intake-a');
        expect(spy).toHaveBeenCalledWith('intake-b');
        expect(spy).toHaveBeenCalledTimes(2);
    });

    it('no reprocesa nada si no hay intakes atascados', async () => {
        const service = makeService([]);
        const spy = jest.spyOn(service, 'processIntake').mockResolvedValue();

        await service.reconcileCron();

        expect(spy).not.toHaveBeenCalled();
    });

    it('el reconcile se dispara al arrancar (onApplicationBootstrap)', async () => {
        const service = makeService([{ id: 'intake-a' }]);
        const spy = jest.spyOn(service, 'processIntake').mockResolvedValue();

        await service.onApplicationBootstrap();
        await flush(); // el bootstrap dispara el reconcile con .catch, sin await

        expect(spy).toHaveBeenCalledWith('intake-a');
    });

    it('un fallo reprocesando un intake no corta el resto', async () => {
        const service = makeService([{ id: 'intake-a' }, { id: 'intake-b' }]);
        const spy = jest.spyOn(service, 'processIntake')
            .mockRejectedValueOnce(new Error('OCR reventó'))
            .mockResolvedValueOnce();

        await expect(service.reconcileCron()).resolves.toBeUndefined();
        expect(spy).toHaveBeenCalledWith('intake-b'); // siguió con el siguiente
    });
});

it('keeps identity and a retryable system diagnosis when allocation fails', async () => {
    const intake={id:'intake-system',phone:'593999999999',image_path:'/x.jpg',received_at:new Date('2026-07-06T14:00:00Z')};
    const db=makeDb([intake]);
    const {ocr,phoneResolution,allocation}=makeCollaborators({matches:[{userId:'user-1',groupId:'group-1',firstName:'Jenny',lastName:'Andrade',dependents:[]}]});
    allocation.buildAllocation.mockRejectedValue(new Error('column reference ambiguous'));
    const service=new ShadowModeService(db,ocr as any,phoneResolution as any,allocation as any,makeNotificationQueue(),makeHumanization(),makeAutoApply(),makeGroups(), makeGroupChoice());
    await expect(service.processIntake(intake.id)).rejects.toThrow('column reference ambiguous');
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO shadow_voucher_decisions'),expect.arrayContaining(['user-1','group-1']));
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('SET processing_error = $2'),[intake.id,'column reference ambiguous',120]);
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE shadow_voucher_decisions SET diagnosis'),[intake.id,expect.stringContaining('processing_failure')]);
    expect(db.query.mock.calls.some(([sql]:[string])=>sql.includes('SET processed_at'))).toBe(false);
});

it('un fallo técnico solo se avisa a la administración, nunca al socio que envió el comprobante', async () => {
    const query = jest.fn((sql: string) => {
        if (sql.includes('FROM whatsapp_receipt_intakes i LEFT JOIN shadow_voucher_decisions')) {
            return Promise.resolve({ rows: [{ phone: '593999999999', matched_user_id: 'user-1', matched_group_id: 'group-1', parsed_transaction_id: '123', parsed_bank_name: 'Pichincha', received_at: new Date('2026-12-14T15:00:00Z'), member_name: 'Andrade - Jenny' }] });
        }
        if (sql.includes('INSERT INTO notification_logs')) return Promise.resolve({ rows: [{ id: 'log-1' }] });
        return Promise.resolve({ rows: [] });
    });
    const queue = makeNotificationQueue();
    const service = new ShadowModeService({ query } as never, {} as never, {} as never, {} as never, queue, makeHumanization(), makeAutoApply(), makeGroups(['0991234567']), makeGroupChoice());
    await (service as unknown as { notifySystemFailure(id: string): Promise<void> }).notifySystemFailure('intake-x');
    expect(queue.enqueue).toHaveBeenCalledWith('0991234567', expect.stringContaining('error técnico'), expect.any(Function), expect.objectContaining({ priority: 'high' }));
    expect(queue.enqueue).not.toHaveBeenCalledWith('593999999999', expect.anything(), expect.anything(), expect.anything());
});
