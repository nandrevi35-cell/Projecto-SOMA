import { ConflictException } from '@nestjs/common';
import { CloseoutService } from './closeout.service';

// Simula la tabla `charges` en memoria -- lo suficientemente fiel a Postgres para
// ejercitar buildStatement/applyCloseout/reverseCloseout sin una base real: cada fila
// tiene id/user_id/type/period/amount/paid_amount/fine_amount/status/loan_id/notes.
function makeCharge(overrides: Partial<any> = {}) {
    return {
        id: `charge-${Math.random().toString(36).slice(2, 9)}`,
        user_id: 'user-1',
        type: 'fee',
        period: '2026-07',
        amount: 20,
        paid_amount: 0,
        fine_amount: 0,
        status: 'pending',
        loan_id: null,
        notes: null,
        ...overrides,
    };
}

class FakeDb {
    charges: any[];
    transfers: any[] = [];
    closures: any[] = [];

    constructor(charges: any[]) {
        this.charges = charges;
    }

    async query(sql: string, params: any[] = []) {
        // buildStatement: cinco SELECT distintos, todos "FROM charges WHERE user_id = $1 AND group_id = $2 AND type ..."
        if (sql.includes("type = 'adminFee'")) {
            return { rows: this.filterByUserType(params[0], 'adminFee', params[1]) };
        }
        if (sql.includes("type = 'loan_interest'") && sql.includes('ORDER BY period')) {
            return { rows: this.filterByUserType(params[0], 'loan_interest', params[1]) };
        }
        if (sql.includes("type IN ('fee', 'agasajo')") && !sql.includes('already_transferred')) {
            return { rows: this.charges.filter(c => c.user_id === params[0] && ['fee', 'agasajo'].includes(c.type) && ['pending', 'partial'].includes(c.status)) };
        }
        if (sql.includes("type = 'loan_capital'") && sql.includes('loan_id')) {
            return { rows: this.filterByUserType(params[0], 'loan_capital', params[1]) };
        }
        if (sql.includes('already_transferred')) {
            const userIds: string[] = params[0];
            const types: string[] = params[2];
            return {
                rows: this.charges
                    .filter(c => userIds.includes(c.user_id) && types.includes(c.type) && ['paid', 'partial'].includes(c.status) && Number(c.paid_amount) > 0)
                    .map(c => ({
                        ...c,
                        already_transferred: this.transfers.filter(t => t.from_charge_id === c.id).reduce((s, t) => s + Number(t.amount), 0),
                    })),
            };
        }
        // applyCloseout
        if (sql.includes("FROM member_closures WHERE group_id") && sql.includes("status = 'active'")) {
            return { rows: this.closures.filter(c => c.group_id === params[0] && c.user_id === params[1] && c.status === 'active') };
        }
        if (sql.includes('FOR UPDATE') && sql.includes('FROM charges')) {
            const charge = this.charges.find(c => c.id === params[0]);
            return { rows: charge ? [{ status: charge.status, paid_amount: charge.paid_amount }] : [] };
        }
        if (sql.startsWith("UPDATE charges SET status = 'omitted'")) {
            const charge = this.charges.find(c => c.id === params[0]);
            if (charge) charge.status = 'omitted';
            return { rows: [] };
        }
        if (sql.startsWith('INSERT INTO charges')) {
            const [group_id, user_id, amount, due_date, period, notes, loan_id] = params;
            const newCharge = makeCharge({ id: `consolidated-charge-${this.charges.length}`, group_id, user_id, type: 'loan_capital', amount: Number(amount), period, notes, loan_id, status: 'pending' });
            this.charges.push(newCharge);
            return { rows: [{ id: newCharge.id }] };
        }
        if (sql === 'SELECT amount FROM charges WHERE id = $1') {
            const charge = this.charges.find(c => c.id === params[0]);
            return { rows: [{ amount: charge.amount }] };
        }
        if (sql.startsWith('UPDATE charges SET paid_amount')) {
            const [paid_amount, status, id] = params;
            const charge = this.charges.find(c => c.id === id);
            if (charge) { charge.paid_amount = Number(paid_amount); charge.status = status; }
            return { rows: [] };
        }
        if (sql.startsWith('INSERT INTO member_closures')) {
            const id = `closure-${this.closures.length}`;
            this.closures.push({ id, group_id: params[0], user_id: params[1], closeout_month: params[2], snapshot: JSON.parse(params[4]), status: 'active' });
            return { rows: [{ id }] };
        }
        if (sql.startsWith('INSERT INTO internal_transfers')) {
            const [group_id, closure_id, from_charge_id, to_charge_id, from_user_id, to_user_id, from_type, to_type, amount] = params;
            this.transfers.push({ group_id, closure_id, from_charge_id, to_charge_id, from_user_id, to_user_id, from_type, to_type, amount: Number(amount) });
            return { rows: [] };
        }
        if (sql.startsWith('SELECT * FROM member_closures WHERE id')) {
            return { rows: this.closures.filter(c => c.id === params[0]) };
        }
        if (sql === 'SELECT status, paid_amount FROM charges WHERE id = $1') {
            const charge = this.charges.find(c => c.id === params[0]);
            return { rows: charge ? [{ status: charge.status, paid_amount: charge.paid_amount }] : [] };
        }
        if (sql.startsWith('UPDATE charges SET status = $1, paid_amount = $2')) {
            const [status, paid_amount, id] = params;
            const charge = this.charges.find(c => c.id === id);
            if (charge) { charge.status = status; charge.paid_amount = Number(paid_amount); }
            return { rows: [] };
        }
        if (sql.startsWith('DELETE FROM charges WHERE id')) {
            this.charges = this.charges.filter(c => c.id !== params[0]);
            return { rows: [] };
        }
        if (sql.startsWith('DELETE FROM internal_transfers WHERE closure_id')) {
            this.transfers = this.transfers.filter(t => t.closure_id !== params[0]);
            return { rows: [] };
        }
        if (sql.startsWith('UPDATE member_closures SET status')) {
            const closure = this.closures.find(c => c.id === params[1]);
            if (closure) closure.status = 'reversed';
            return { rows: [] };
        }
        if (sql.startsWith('BEGIN') || sql.startsWith('COMMIT') || sql.startsWith('ROLLBACK')) {
            return { rows: [] };
        }
        throw new Error(`Unexpected query in test: ${sql}`);
    }

    private filterByUserType(userId: string, type: string, _groupId: string) {
        return this.charges.filter(c => c.user_id === userId && c.type === type && ['pending', 'partial'].includes(c.status));
    }

    getClient() {
        const db = this;
        return Promise.resolve({
            query: (sql: string, params: any[] = []) => db.query(sql, params),
            release: () => { },
        } as any);
    }
}

function makeService(charges: any[]) {
    const db = new FakeDb(charges);
    const service = new CloseoutService(db as any);
    return { service, db };
}

describe('CloseoutService.buildStatement', () => {
    it('clasifica adminFee como exigible sin importar el período', async () => {
        const { service } = makeService([
            makeCharge({ type: 'adminFee', period: '2026-01', amount: 10 }),
        ]);
        const statement = await service.buildStatement('group-1', 'user-1', '2026-07');
        expect(statement.chargeableDebts).toHaveLength(1);
        expect(statement.chargeableDebts[0].type).toBe('adminFee');
        expect(statement.chargeableDebts[0].outstanding).toBe(10);
    });

    it('interés con period <= cierre es exigible; period > cierre se omite', async () => {
        const { service } = makeService([
            makeCharge({ type: 'loan_interest', period: '2026-07', amount: 5 }),
            makeCharge({ type: 'loan_interest', period: '2026-08', amount: 5 }),
        ]);
        const statement = await service.buildStatement('group-1', 'user-1', '2026-07');
        expect(statement.chargeableDebts.filter(d => d.type === 'loan_interest')).toHaveLength(1);
        expect(statement.omittedChargeIds).toHaveLength(1);
    });

    it('aporte/agasajo futuro se omite; el vencido/actual sigue siendo deuda exigible', async () => {
        const { service } = makeService([
            makeCharge({ type: 'fee', period: '2026-06', amount: 20 }), // vencido/actual
            makeCharge({ type: 'agasajo', period: '2026-12', amount: 15 }), // futuro
        ]);
        const statement = await service.buildStatement('group-1', 'user-1', '2026-07');
        expect(statement.chargeableDebts.some(d => d.type === 'fee')).toBe(true);
        expect(statement.omittedChargeIds).toHaveLength(1);
    });

    it('consolida el capital futuro de un préstamo en una sola cuota, dejando el vencido/actual intacto', async () => {
        const { service } = makeService([
            makeCharge({ type: 'loan_capital', period: '2026-07', amount: 30, loan_id: 'loan-1' }),
            makeCharge({ type: 'loan_capital', period: '2026-08', amount: 30, loan_id: 'loan-1' }),
            makeCharge({ type: 'loan_capital', period: '2026-09', amount: 30, loan_id: 'loan-1' }),
        ]);
        const statement = await service.buildStatement('group-1', 'user-1', '2026-07');
        expect(statement.consolidatedCapitals).toHaveLength(1);
        expect(statement.consolidatedCapitals[0].totalAmount).toBe(60); // agosto + septiembre
        expect(statement.consolidatedCapitals[0].supersededChargeIds).toHaveLength(2);
        // La cuota de julio (period <= cierre) NO se consolida, sigue como deuda normal.
        expect(statement.chargeableDebts.some(d => d.period === '2026-07' && d.type === 'loan_capital')).toBe(true);
    });

    it('consolida el capital futuro de CADA préstamo activo por separado cuando el socio tiene más de uno', async () => {
        const { service } = makeService([
            makeCharge({ type: 'loan_capital', period: '2026-08', amount: 30, loan_id: 'loan-1' }),
            makeCharge({ type: 'loan_capital', period: '2026-08', amount: 10, loan_id: 'loan-2' }),
        ]);
        const statement = await service.buildStatement('group-1', 'user-1', '2026-07');
        expect(statement.consolidatedCapitals).toHaveLength(2);
        const totals = statement.consolidatedCapitals.map(c => c.totalAmount).sort();
        expect(totals).toEqual([10, 30]);
        expect(statement.chargeableDebts.filter(d => d.chargeId.startsWith('consolidated-'))).toHaveLength(2);
    });

    it('pone a disposición el ahorro de un miembro vinculado (cruce familiar libre, no solo jefe/dependiente)', async () => {
        const { service } = makeService([
            makeCharge({ id: 'savings-linked', user_id: 'user-2', type: 'fee', amount: 50, paid_amount: 50, status: 'paid' }),
        ]);
        const statement = await service.buildStatement('group-1', 'user-1', '2026-07', ['user-2']);
        expect(statement.savingsAvailable).toHaveLength(1);
        expect(statement.savingsAvailable[0].userId).toBe('user-2');
        expect(statement.totals.totalSavingsAvailable).toBe(50);
    });
});

describe('CloseoutService.applyCloseout', () => {
    it('salda una deuda con ahorro propio mediante un traspaso interno neto-cero, sin tocar el cargo origen', async () => {
        const savingsCharge = makeCharge({ id: 'savings-1', type: 'fee', amount: 20, paid_amount: 20, status: 'paid', period: '2026-06' });
        const debtCharge = makeCharge({ id: 'debt-1', type: 'adminFee', amount: 15, paid_amount: 0, status: 'pending', period: '2026-07' });
        const { service, db } = makeService([savingsCharge, debtCharge]);

        const result = await service.applyCloseout('group-1', 'user-1', '2026-07', [], [debtCharge.id], 'admin');

        expect(result.success).toBe(true);
        expect(result.totalSettled).toBe(15);

        // El cargo destino (deuda) queda saldado...
        expect(debtCharge.status).toBe('paid');
        expect(debtCharge.paid_amount).toBe(15);
        // ...pero el cargo origen (ahorro) NUNCA se toca -- el mes de origen no se reabre.
        expect(savingsCharge.status).toBe('paid');
        expect(savingsCharge.paid_amount).toBe(20);

        // El traspaso quedó registrado con neto cero implícito (mismo monto sale de un
        // tipo y entra al otro, nunca se crea ni se destruye dinero).
        expect(db.transfers).toHaveLength(1);
        expect(db.transfers[0].amount).toBe(15);
        expect(db.transfers[0].from_type).toBe('fee');
        expect(db.transfers[0].to_type).toBe('adminFee');
    });

    it('omite las cuotas futuras de aporte/agasajo/interés sin borrarlas', async () => {
        const futureFee = makeCharge({ id: 'future-fee', type: 'fee', period: '2026-12', amount: 20 });
        const { service, db } = makeService([futureFee]);

        await service.applyCloseout('group-1', 'user-1', '2026-07', [], [], 'admin');

        expect(futureFee.status).toBe('omitted');
        expect(db.charges).toContain(futureFee); // preservado, no borrado
    });

    it('consolida el capital futuro en una única cuota nueva tipo agasajo, superseding las originales', async () => {
        const futureCapital1 = makeCharge({ id: 'cap-1', type: 'loan_capital', period: '2026-08', amount: 30, loan_id: 'loan-1' });
        const futureCapital2 = makeCharge({ id: 'cap-2', type: 'loan_capital', period: '2026-09', amount: 30, loan_id: 'loan-1' });
        const { service, db } = makeService([futureCapital1, futureCapital2]);

        await service.applyCloseout('group-1', 'user-1', '2026-07', [], [], 'admin');

        expect(futureCapital1.status).toBe('omitted');
        expect(futureCapital2.status).toBe('omitted');
        const consolidated = db.charges.find(c => c.type === 'loan_capital' && c.status === 'pending' && c.id.startsWith('consolidated-charge'));
        expect(consolidated).toBeDefined();
        expect(consolidated.amount).toBe(60);
    });

    it('rechaza un segundo cierre si el socio ya tiene uno activo', async () => {
        const { service } = makeService([makeCharge()]);
        await service.applyCloseout('group-1', 'user-1', '2026-07', [], [], 'admin');
        await expect(service.applyCloseout('group-1', 'user-1', '2026-07', [], [], 'admin')).rejects.toThrow(ConflictException);
    });
});

describe('CloseoutService.reverseCloseout', () => {
    it('deshace limpio cuando nada cambió desde el cierre', async () => {
        const savingsCharge = makeCharge({ id: 'savings-1', type: 'fee', amount: 20, paid_amount: 20, status: 'paid' });
        const debtCharge = makeCharge({ id: 'debt-1', type: 'adminFee', amount: 15, paid_amount: 0, status: 'pending' });
        const { service, db } = makeService([savingsCharge, debtCharge]);

        const applyResult = await service.applyCloseout('group-1', 'user-1', '2026-07', [], [debtCharge.id], 'admin');
        const undoResult = await service.reverseCloseout(applyResult.closureId, 'admin');

        expect(undoResult.success).toBe(true);
        expect(debtCharge.status).toBe('pending');
        expect(debtCharge.paid_amount).toBe(0);
        expect(db.transfers).toHaveLength(0);
        expect(db.closures[0].status).toBe('reversed');
    });

    it('rechaza el deshacer COMPLETO (todo-o-nada) si un cargo tocado cambió desde el cierre', async () => {
        const futureFee = makeCharge({ id: 'future-fee', type: 'fee', period: '2026-12', amount: 20, status: 'pending' });
        const { service } = makeService([futureFee]);

        const applyResult = await service.applyCloseout('group-1', 'user-1', '2026-07', [], [], 'admin');
        expect(futureFee.status).toBe('omitted'); // el cierre lo dejó omitido -- eso quedó en el snapshot

        // Simula un pago nuevo llegado después del cierre sobre ese mismo cargo (ej. un
        // ajuste manual del admin que reabrió el cargo y le registró un pago).
        futureFee.paid_amount = 20;
        futureFee.status = 'partial';

        await expect(service.reverseCloseout(applyResult.closureId, 'admin')).rejects.toThrow(ConflictException);
        // Nada se revirtió parcialmente: el estado sigue siendo el "cambiado", no volvió a 'omitted'.
        expect(futureFee.status).toBe('partial');
    });
});
