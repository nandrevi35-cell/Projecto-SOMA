import { ChargesSuspensionService } from './charges-suspension.service';

// Panel de Suspensión, nivel 2: settleMemberSavings ya no debe tocar voucher_allocations
// ni el cargo-fuente (la cuota de ahorro ya pagada) -- todo el movimiento de dinero
// queda registrado en internal_transfers. Estos specs verifican esa invariante
// directamente: ninguna query de este método debe mencionar voucher_allocations, y el
// cargo-fuente nunca debe aparecer como target de un UPDATE.

function makeClient(overrides: Partial<{
    groupConfig: any;
    charges: any[];
    priorTransfers: { from_charge_id: string; total: string }[];
    linkedGroupMembers: { user_id: string }[];
}> = {}) {
    const groupConfig = overrides.groupConfig ?? {
        fees: { fineType: 'none' },
        agasajo: { fineType: 'none' },
        loans: { fineType: 'none' },
    };
    const charges = overrides.charges ?? [];
    const priorTransfers = overrides.priorTransfers ?? [];
    const linkedGroupMembers = overrides.linkedGroupMembers ?? [];

    const insertedTransfers: any[] = [];
    const chargeUpdates: any[] = [];

    const query = jest.fn((sql: string, params?: any[]) => {
        if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) {
            return Promise.resolve();
        }
        if (sql.includes('SELECT user_id FROM group_members WHERE group_id')) {
            return Promise.resolve({ rows: linkedGroupMembers });
        }
        if (sql.includes('WITH target AS')) {
            // resolveFamilyMemberIds: sin family_head_id en este spec, devuelve solo el propio id
            return Promise.resolve({ rows: [{ user_id: params![1] }] });
        }
        if (sql.includes('SELECT modules_config, capital_books FROM savings_groups')) {
            return Promise.resolve({ rows: [{ modules_config: groupConfig }] });
        }
        // Cierre aprobado: por defecto no (Postgres real en test/voucher-delete-used-savings-db.e2e-spec.ts).
        if (sql.includes("FROM annual_closeouts WHERE group_id = $1 AND status = 'frozen'")) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('FROM charges c') && sql.includes('LEFT JOIN loans l') && sql.includes('FOR UPDATE OF c')) {
            return Promise.resolve({ rows: charges });
        }
        if (sql.includes('SELECT from_charge_id, SUM(amount) as total FROM internal_transfers')) {
            return Promise.resolve({ rows: priorTransfers });
        }
        if (sql.includes('INSERT INTO internal_transfers')) {
            const row = {
                id: `transfer-${insertedTransfers.length + 1}`,
                group_id: params![0], from_charge_id: params![1], to_charge_id: params![2],
                from_user_id: params![3], to_user_id: params![4], from_type: params![5], to_type: params![6],
                amount: params![7],
            };
            insertedTransfers.push(row);
            return Promise.resolve({ rows: [{ id: row.id }] });
        }
        if (sql.includes('UPDATE charges SET paid_amount')) {
            chargeUpdates.push({ sql, params });
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('INSERT INTO member_action_log')) {
            return Promise.resolve({ rows: [{ id: 'action-1' }] });
        }
        if (sql.includes('UPDATE internal_transfers SET action_id')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('INSERT INTO member_settlements')) {
            return Promise.resolve({ rows: [] });
        }
        // Pago de gestión (docs/pago-de-gestion.md): sin su migración, nada que descontar.
        if (sql.includes('to_regclass')) return Promise.resolve({ rows: [{ ok: false }] });
        // Egresos pagados con ahorro (docs/pago-de-egreso-con-ahorro.md): ninguno en estas pruebas.
        if (sql.includes('savings_user_id')) return Promise.resolve({ rows: [] });
        throw new Error(`Unexpected query: ${sql}`);
    });

    return { query, release: jest.fn(), insertedTransfers, chargeUpdates };
}

function makeDb(client: ReturnType<typeof makeClient>) {
    return { getClient: jest.fn().mockResolvedValue(client) } as any;
}

function makeService(client: ReturnType<typeof makeClient>) {
    return new ChargesSuspensionService(makeDb(client));
}

describe('ChargesSuspensionService.settleMemberSavings (ledger, nivel 2)', () => {
    it('nunca toca voucher_allocations ni el cargo-fuente: solo inserta en internal_transfers y actualiza el destino', async () => {
        const sourceCharge = {
            id: 'charge-source', user_id: 'user-1', type: 'fee', status: 'paid',
            amount: '20.00', paid_amount: '20.00', fine_amount: '0', period: '2026-01',
            due_date: '2026-01-15', loan_amount: null, loan_interest_rate: null,
        };
        const targetCharge = {
            id: 'charge-target', user_id: 'user-1', type: 'adminFee', status: 'pending',
            amount: '15.00', paid_amount: '0', fine_amount: '0', period: '2026-02',
            due_date: '2026-02-15', loan_amount: null, loan_interest_rate: null,
        };
        const client = makeClient({ charges: [sourceCharge, targetCharge] });
        const service = makeService(client);

        const result = await service.settleMemberSavings('group-1', 'user-1', undefined, 'admin');

        // Invariante central: ninguna query de esta operación toca voucher_allocations.
        const touchedAllocations = client.query.mock.calls.some(([sql]: [string]) => sql.includes('voucher_allocations'));
        expect(touchedAllocations).toBe(false);

        // El cargo-fuente nunca aparece como target de un UPDATE charges.
        const sourceTouched = client.chargeUpdates.some((u: any) => u.params.includes(sourceCharge.id));
        expect(sourceTouched).toBe(false);

        // Un solo traspaso, por el monto exacto de la deuda (menor que el ahorro disponible).
        expect(client.insertedTransfers).toHaveLength(1);
        expect(client.insertedTransfers[0].amount).toBe('15.00');
        expect(client.insertedTransfers[0].from_charge_id).toBe(sourceCharge.id);
        expect(client.insertedTransfers[0].to_charge_id).toBe(targetCharge.id);

        expect(result.applied).toBe(15);
        expect(result.favorBefore).toBe(20);
        expect(result.debtBefore).toBe(15);
    });

    it('el ahorro reclamable resta traspasos previos (internal_transfers), no voucher_allocations', async () => {
        const sourceCharge = {
            id: 'charge-source', user_id: 'user-1', type: 'fee', status: 'paid',
            amount: '20.00', paid_amount: '20.00', fine_amount: '0', period: '2026-01',
            due_date: '2026-01-15', loan_amount: null, loan_interest_rate: null,
        };
        const targetCharge = {
            id: 'charge-target', user_id: 'user-1', type: 'adminFee', status: 'pending',
            amount: '15.00', paid_amount: '0', fine_amount: '0', period: '2026-02',
            due_date: '2026-02-15', loan_amount: null, loan_interest_rate: null,
        };
        // Ya se transfirieron $18 de los $20 originales en una liquidación anterior.
        const client = makeClient({
            charges: [sourceCharge, targetCharge],
            priorTransfers: [{ from_charge_id: sourceCharge.id, total: '18.00' }],
        });
        const service = makeService(client);

        const result = await service.settleMemberSavings('group-1', 'user-1', undefined, 'admin');

        // Solo quedan $2 de ahorro reclamable -> eso es lo máximo que se puede aplicar.
        expect(result.favorBefore).toBe(2);
        expect(client.insertedTransfers[0].amount).toBe('2.00');
    });

    it('con linkedUserIds explícito, valida contra group_members y cruza ahorro entre socios arbitrarios', async () => {
        const sourceCharge = {
            id: 'charge-source', user_id: 'user-2', type: 'agasajo', status: 'paid',
            amount: '30.00', paid_amount: '30.00', fine_amount: '0', period: '2026-01',
            due_date: '2026-01-15', loan_amount: null, loan_interest_rate: null,
        };
        const targetCharge = {
            id: 'charge-target', user_id: 'user-1', type: 'fee', status: 'pending',
            amount: '10.00', paid_amount: '0', fine_amount: '0', period: '2026-02',
            due_date: '2026-02-15', loan_amount: null, loan_interest_rate: null,
        };
        const client = makeClient({
            charges: [sourceCharge, targetCharge],
            linkedGroupMembers: [{ user_id: 'user-1' }, { user_id: 'user-2' }],
        });
        const service = makeService(client);

        const result = await service.settleMemberSavings('group-1', 'user-1', undefined, 'admin', undefined, ['user-2']);

        expect(result.linkedUserIds.sort()).toEqual(['user-1', 'user-2']);
        expect(client.insertedTransfers[0].from_user_id).toBe('user-2');
        expect(client.insertedTransfers[0].to_user_id).toBe('user-1');
    });

    it('sin ahorro ni deuda, no inserta traspasos ni actualiza cargos', async () => {
        const client = makeClient({ charges: [] });
        const service = makeService(client);

        const result = await service.settleMemberSavings('group-1', 'user-1', undefined, 'admin');

        expect(result.applied).toBe(0);
        expect(client.insertedTransfers).toHaveLength(0);
        // Rollback inmediato: nunca llega a intentar el INSERT de member_action_log.
        const loggedAction = client.query.mock.calls.some(([sql]: [string]) => sql.includes('INSERT INTO member_action_log'));
        expect(loggedAction).toBe(false);
    });
});
