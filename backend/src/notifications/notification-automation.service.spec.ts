import { NotificationAutomationService } from './notification-automation.service';

// Filas tal como las devuelve getSuspendedDebtCandidates: una fila por cuota de
// loan_capital pendiente/parcial de un socio suspendido (join group_members+users+charges).
function chargeRow(overrides: Partial<{
    group_id: string; user_id: string; first_name: string; telefono: string | null;
    notes: string | null; period: string; amount: string; paid_amount: string | null; due_date: string;
}> = {}) {
    return {
        group_id: 'group-1',
        user_id: 'user-1',
        first_name: 'Arleth',
        telefono: '0984875455',
        notes: 'Capital 2/4 - Préstamo loan-1',
        period: '2026-07',
        amount: '112.50',
        paid_amount: '18.31',
        due_date: '2026-07-15T23:59:59.999Z',
        ...overrides,
    };
}

function makeDb(overrides: Partial<{ candidateRows: any[]; alreadySentUserIds: string[] }> = {}) {
    const alreadySent = new Set(overrides.alreadySentUserIds ?? []);
    const query = jest.fn().mockImplementation((sql: string, params?: any[]) => {
        if (sql.includes('FROM group_members gm') && sql.includes('JOIN charges c')) {
            return Promise.resolve({ rows: overrides.candidateRows ?? [chargeRow()] });
        }
        if (sql.includes('SELECT 1 FROM notification_logs') && sql.includes('suspended_capital_weekly')) {
            const userId = params?.[0];
            return Promise.resolve({ rows: alreadySent.has(userId) ? [{ x: 1 }] : [] });
        }
        if (sql.includes('INSERT INTO notification_logs')) {
            return Promise.resolve({ rows: [{ id: `log-${params?.[1]}` }] });
        }
        if (sql.includes('UPDATE notification_logs')) {
            return Promise.resolve({ rows: [] });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

function makeQueue() {
    return { enqueue: jest.fn() } as any;
}

describe('NotificationAutomationService.runSuspendedDebtReminder', () => {
    it('junta las cuotas de un mismo socio en un solo candidato y calcula el pendiente real (amount - paid_amount)', async () => {
        const db = makeDb({
            candidateRows: [
                chargeRow({ notes: 'Capital 2/4 - Préstamo loan-1', amount: '112.50', paid_amount: '18.31' }),
                chargeRow({ notes: 'Capital 3/4 - Préstamo loan-1', amount: '112.50', paid_amount: '0' }),
            ],
        });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder();

        expect(result).toEqual({ evaluated: 1, sent: 1 });
        expect(queue.enqueue).toHaveBeenCalledTimes(1);
        const [phone, message] = queue.enqueue.mock.calls[0];
        expect(phone).toBe('0984875455');
        expect(message).toContain('Capital 2/4: $94.19'); // 112.50 - 18.31
        expect(message).toContain('Capital 3/4: $112.50');
        expect(message).toContain('Total pendiente: $206.69*');
    });

    it('no manda nada si el capital pendiente ya llegó a $0 (cuota cerrada)', async () => {
        const db = makeDb({ candidateRows: [chargeRow({ amount: '112.50', paid_amount: '112.50' })] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder();

        expect(result).toEqual({ evaluated: 0, sent: 0 });
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('no manda nada si el socio no tiene teléfono registrado', async () => {
        const db = makeDb({ candidateRows: [chargeRow({ telefono: null })] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder();

        expect(result).toEqual({ evaluated: 0, sent: 0 });
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('no vuelve a mandar al mismo socio si ya se le envió esta semana (dedup)', async () => {
        const db = makeDb({ candidateRows: [chargeRow()], alreadySentUserIds: ['user-1'] });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder();

        expect(result).toEqual({ evaluated: 1, sent: 0 }); // sigue siendo candidato, solo no se reenvía
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('groupIdFilter (botón de prueba manual) solo evalúa ese grupo', async () => {
        const db = makeDb({
            candidateRows: [
                chargeRow({ user_id: 'user-1', group_id: 'group-1' }),
                chargeRow({ user_id: 'user-2', group_id: 'group-2', first_name: 'Milton', telefono: '0991782113' }),
            ],
        });
        const queue = makeQueue();
        const service = new NotificationAutomationService(db, {} as any, queue);

        const result = await service.runSuspendedDebtReminder('group-2');

        expect(result).toEqual({ evaluated: 1, sent: 1 });
        expect(queue.enqueue).toHaveBeenCalledWith('0991782113', expect.any(String), expect.any(Function));
    });
});
