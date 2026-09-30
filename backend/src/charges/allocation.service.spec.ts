import { AllocationService } from './allocation.service';

function makeDb(charges: any[], moduleConfig: any = {}) {
    const query = jest.fn((sql: string) => {
        if (sql.includes('FROM savings_groups')) {
            return Promise.resolve({ rows: [{ modules_config: moduleConfig }] });
        }
        if (sql.includes('FROM charges')) {
            return Promise.resolve({ rows: charges });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

const NOW = new Date('2026-07-06T12:00:00');

function charge(overrides: Partial<{ id: string; type: string; amount: number; paid_amount: number; due_date: string; status: string }> = {}) {
    return {
        id: 'charge-1',
        type: 'fees',
        amount: 20,
        paid_amount: 0,
        due_date: '2026-07-31', // fin del período actual por defecto -- no vencido, sin multa, pero sigue siendo "candidato" para la búsqueda de combinación exacta (no es un período futuro lejano)
        status: 'pending',
        ...overrides,
    };
}

describe('AllocationService.buildAllocation', () => {
    it('cubre exacto un único cargo pendiente sin dejar resto (estrategia exact_match)', async () => {
        const db = makeDb([charge({ amount: 20 })]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.leftoverAmount).toBe(0);
        expect(result.fullyCoveredChargeIds).toEqual(['charge-1']);
        expect(result.partiallyCoveredChargeId).toBeNull();
        expect(result.strategy).toBe('exact_match');
        expect(result.ambiguousExactMatch).toBe(false);
    });

    it('marca como ambigua una suma exacta que podría pagar dos cargos distintos', async () => {
        const db = makeDb([
            charge({ id: 'cuota-julio', type: 'fee', amount: 20 }),
            charge({ id: 'agasajo-julio', type: 'agasajo', amount: 20 }),
        ]);
        const result = await new AllocationService(db).buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.strategy).toBe('exact_match');
        expect(result.ambiguousExactMatch).toBe(true);
        expect(result.allocations).toHaveLength(1); // propuesta visible, todavía no autorización para aplicarla
    });

    it('deja un cargo como parcialmente cubierto cuando el monto no alcanza y no hay combinación exacta', async () => {
        const db = makeDb([charge({ id: 'charge-1', amount: 50 })]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.leftoverAmount).toBe(0);
        expect(result.fullyCoveredChargeIds).toEqual([]);
        expect(result.partiallyCoveredChargeId).toBe('charge-1');
        expect(result.strategy).toBe('sequential_fill');
    });

    it('reparte por antigüedad cuando no hay ninguna combinación exacta posible', async () => {
        const db = makeDb([
            charge({ id: 'charge-old', amount: 15, due_date: '2026-01-01' }),
            charge({ id: 'charge-new', amount: 30, due_date: '2026-06-01' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 40, NOW);

        expect(result.allocations).toEqual([
            { chargeId: 'charge-old', amount: 15, fine: 0 },
            { chargeId: 'charge-new', amount: 25, fine: 0 },
        ]);
        expect(result.fullyCoveredChargeIds).toEqual(['charge-old']);
        expect(result.partiallyCoveredChargeId).toBe('charge-new');
        expect(result.leftoverAmount).toBe(0);
        expect(result.strategy).toBe('sequential_fill');
    });

    it('deja como sobrante lo que excede los cargos pendientes, sin inventar a qué aplicarlo', async () => {
        const db = makeDb([charge({ amount: 20 })]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 30, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.leftoverAmount).toBe(10);
        expect(result.fullyCoveredChargeIds).toEqual(['charge-1']);
    });

    it('nunca reporta la multa como cobrada cuando el pago exacto solo cubrió la base del cargo (aunque esté vencido y tenga multa viva)', async () => {
        // outstandingCents (el objetivo de la búsqueda exacta) es SIEMPRE solo la base --
        // la multa nunca fue parte de los $20 que mandó el socio, así que reportarla
        // como cobrada es falso aunque el cargo quede 'paid'. Caso real: María Figueroa
        // pagó exactamente capital+interés y el sistema le avisó "tu multa quedó
        // saldada" sin haberla cobrado -- ver allocation.service.ts toFullyCoveredAllocation.
        const db = makeDb(
            [charge({ amount: 20, due_date: '2026-06-01', type: 'fees' })], // vencido respecto a NOW (2026-07-06)
            { fees: { fineType: 'fixed', fineAmount: '5' } },
        );
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.strategy).toBe('exact_match');
    });

    it('no calcula multa si el pago solo cubre parcialmente el cargo, aunque esté vencido', async () => {
        const db = makeDb(
            [charge({ amount: 20, due_date: '2026-06-01', type: 'fees' })],
            { fees: { fineType: 'fixed', fineAmount: '5' } },
        );
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 10, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 10, fine: 0 }]);
        expect(result.partiallyCoveredChargeId).toBe('charge-1');
    });

    it('asigna principal y multa por separado cuando el comprobante contiene ambos importes', async () => {
        // Daniel: $20 de aporte vencido + $2.50 de multa + $0.50 de gestión.
        // La multa no puede terminar como $2.50 adicionales del aporte ni pasar a
        // un cargo futuro: ChargesService recibe amount=22.50 y fine=2.50.
        const db = makeDb([
            charge({ id: 'aporte', type: 'fee', amount: 20, due_date: '2026-06-15' }),
            charge({ id: 'gestion', type: 'adminFee', amount: 0.5, due_date: '2026-06-15' }),
            charge({ id: 'futuro', type: 'fee', amount: 20, due_date: '2026-08-15' }),
        ], { fees: { fineType: 'fixed', fineAmount: '2.5' } });
        const service = new AllocationService(db);

        const result = await service.buildAllocation('daniel', 'group-1', 23, NOW);

        expect(result.strategy).toBe('exact_match');
        expect(result.allocations).toEqual([
            { chargeId: 'aporte', amount: 22.5, fine: 2.5 },
            { chargeId: 'gestion', amount: 0.5, fine: 0 },
        ]);
        expect(result.allocations.find((a) => a.chargeId === 'futuro')).toBeUndefined();
    });

    it('no usa cargos futuros cuando no existe una combinación exacta', async () => {
        const db = makeDb([
            charge({ id: 'actual', amount: 20, due_date: '2026-07-15' }),
            charge({ id: 'futuro', amount: 20, due_date: '2026-08-15' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 25, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'actual', amount: 20, fine: 0 }]);
        expect(result.leftoverAmount).toBe(5);
        expect(result.allocations.find((a) => a.chargeId === 'futuro')).toBeUndefined();
    });

    it('ignora un pago previo parcial ya registrado (paid_amount) al calcular lo pendiente', async () => {
        const db = makeDb([charge({ amount: 50, paid_amount: 30 })]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.fullyCoveredChargeIds).toEqual(['charge-1']);
        expect(result.leftoverAmount).toBe(0);
    });

    it('devuelve todo el monto como sobrante si el usuario no tiene cargos pendientes', async () => {
        const db = makeDb([]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([]);
        expect(result.leftoverAmount).toBe(20);
        expect(result.strategy).toBe('none');
    });

    it('usa el mes de Ecuador al decidir qué cargos participan en una coincidencia exacta', async () => {
        // 01-oct 02:00 UTC todavía es 30-sep en Ecuador. El cargo de octubre no debe
        // desplazar una combinación exacta válida de septiembre.
        const db = makeDb([
            charge({ id: 'gestion-septiembre', type: 'adminFee', amount: 0.5, due_date: '2026-09-15' }),
            charge({ id: 'aporte-septiembre', amount: 20, due_date: '2026-09-15' }),
            charge({ id: 'aporte-octubre', amount: 20, due_date: '2026-10-15' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, new Date('2026-10-01T02:00:00Z'));

        expect(result.strategy).toBe('exact_match');
        expect(result.fullyCoveredChargeIds).toEqual(['aporte-septiembre']);
    });

    describe('escenario: un cargo viejo chico no debe "comerse" un pago exacto de otro cargo', () => {
        it('paga completo el aporte del período actual y deja intacto (sin tocar) un gestión viejo pendiente', async () => {
            // Exactamente el caso descrito: gestión de un mes anterior sin pagar ($0.50,
            // más antiguo) + aporte de julio ($20, más nuevo). El socio manda $20 exactos
            // pensando que cubre solo su aporte. Un reparto ciego por antigüedad tomaría
            // $0.50 del gestión primero y dejaría el aporte en partial ($19.50/$20),
            // generando una multa espuria sobre el aporte por culpa del gestión viejo.
            const db = makeDb([
                charge({ id: 'gestion-viejo', type: 'adminFee', amount: 0.5, due_date: '2026-06-01' }),
                charge({ id: 'aporte-julio', type: 'fees', amount: 20, due_date: '2026-07-15' }),
            ]);
            const service = new AllocationService(db);

            const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

            expect(result.strategy).toBe('exact_match');
            expect(result.allocations).toEqual([{ chargeId: 'aporte-julio', amount: 20, fine: 0 }]);
            expect(result.fullyCoveredChargeIds).toEqual(['aporte-julio']);
            expect(result.partiallyCoveredChargeId).toBeNull();
            expect(result.leftoverAmount).toBe(0);
            // El gestión viejo NO aparece en las asignaciones -- queda tal cual estaba.
            expect(result.allocations.find((a) => a.chargeId === 'gestion-viejo')).toBeUndefined();
        });

        it('cubre ambos cargos completos cuando el comprobante es exactamente la suma de los dos (aporte + gestión)', async () => {
            const db = makeDb([
                charge({ id: 'gestion-viejo', type: 'adminFee', amount: 0.5, due_date: '2026-06-01' }),
                charge({ id: 'aporte-julio', type: 'fees', amount: 20, due_date: '2026-07-15' }),
            ]);
            const service = new AllocationService(db);

            const result = await service.buildAllocation('user-1', 'group-1', 20.5, NOW);

            expect(result.strategy).toBe('exact_match');
            expect(result.fullyCoveredChargeIds.sort()).toEqual(['aporte-julio', 'gestion-viejo']);
            expect(result.partiallyCoveredChargeId).toBeNull();
            expect(result.leftoverAmount).toBe(0);
        });

        it('cuando hay varias combinaciones exactas posibles, prefiere la que cubre el cargo ya vencido', async () => {
            // Dos cargos de $20 (mismo monto): uno vencido (más antiguo) y uno futuro sin
            // vencer, más un tercero de $20 no relacionado. Un pago de $20 podría cubrir
            // cualquiera de los dos primeros con el mismo resultado numérico, pero debe
            // preferir el que ya está vencido/en riesgo de multa.
            const db = makeDb([
                charge({ id: 'vencido', amount: 20, due_date: '2026-01-01' }), // vencido
                charge({ id: 'futuro', amount: 20, due_date: '2099-01-01' }), // no vencido
            ]);
            const service = new AllocationService(db);

            const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

            expect(result.fullyCoveredChargeIds).toEqual(['vencido']);
        });

        it('encuentra la combinación exacta del período actual aunque haya muchos cargos de meses futuros generados por adelantado', async () => {
            // Bug real de producción: un miembro con cargos generados varios meses por
            // adelantado (16 cargos pendientes en total) hacía que la búsqueda de
            // combinación exacta se saltara entera por superar el tope defensivo de
            // cantidad de cargos -- cayendo al reparto secuencial ciego, que tomaba dos
            // "gestión" viejas de $0.50 y dejaba el aporte de $20 en partial. El fix:
            // acotar los candidatos a vencidos/período actual, no al total de pendientes.
            const futureCharges = Array.from({ length: 11 }, (_, i) => {
                const d = new Date(2026, 8 + i, 15); // Date maneja el overflow de mes solo (sep-2026 .. jul-2027)
                const dueDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-15`;
                return charge({ id: `futuro-${i}`, type: 'fees', amount: 20, due_date: dueDate });
            });
            const db = makeDb([
                charge({ id: 'gestion-mayo', type: 'adminFee', amount: 0.5, due_date: '2026-05-15' }),
                charge({ id: 'gestion-junio', type: 'adminFee', amount: 0.5, due_date: '2026-06-15' }),
                charge({ id: 'aporte-julio', type: 'fees', amount: 20, due_date: '2026-07-15' }),
                charge({ id: 'prestamo-julio', type: 'loan_payment', amount: 60, due_date: '2026-07-15' }),
                charge({ id: 'gestion-julio', type: 'adminFee', amount: 0.5, due_date: '2026-07-15' }),
                ...futureCharges, // 11 cargos de meses futuros (sep-2026 a jul-2027) -- no deberían participar
            ]);
            const service = new AllocationService(db);

            const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

            expect(result.strategy).toBe('exact_match');
            expect(result.fullyCoveredChargeIds).toEqual(['aporte-julio']);
            expect(result.allocations.find((a) => a.chargeId === 'gestion-mayo')).toBeUndefined();
            expect(result.allocations.find((a) => a.chargeId === 'gestion-junio')).toBeUndefined();
        });
    });
});

describe('AllocationService.buildAllocationForCandidates', () => {
    function chargeFor(userId: string, overrides: Partial<{ id: string; type: string; amount: number; paid_amount: number; due_date: string; status: string }> = {}) {
        return { ...charge(overrides), user_id: userId };
    }

    it('encuentra una combinación exacta sumando cargos de dos usuarios distintos (ej. cabeza de familia + dependiente)', async () => {
        // Caso real: Carolina manda $20.50 (su aporte + gestión) + $20.50 de Ismael, su
        // dependiente, en un solo comprobante de $41.00 -- ninguno de los dos por
        // separado calza exacto, pero juntos sí.
        const db = makeDb([
            chargeFor('carolina', { id: 'carolina-aporte', amount: 20, due_date: '2026-07-15' }),
            chargeFor('carolina', { id: 'carolina-gestion', type: 'adminFee', amount: 0.5, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-aporte', amount: 20, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-gestion', type: 'adminFee', amount: 0.5, due_date: '2026-07-15' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocationForCandidates(['carolina', 'ismael'], 'group-1', 41, NOW);

        expect(result.strategy).toBe('exact_match');
        expect(result.leftoverAmount).toBe(0);
        expect(result.fullyCoveredChargeIds.sort()).toEqual(['carolina-aporte', 'carolina-gestion', 'ismael-aporte', 'ismael-gestion']);
        expect(result.allocations.find((a) => a.chargeId === 'ismael-aporte')?.userId).toBe('ismael');
        expect(result.allocations.find((a) => a.chargeId === 'carolina-aporte')?.userId).toBe('carolina');
    });

    it('no encuentra combinación exacta -> strategy none, deja todo el monto como sobrante (nunca reparte parcial entre usuarios distintos)', async () => {
        const db = makeDb([
            chargeFor('carolina', { id: 'carolina-aporte', amount: 20, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-aporte', amount: 25, due_date: '2026-07-15' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocationForCandidates(['carolina', 'ismael'], 'group-1', 41, NOW);

        expect(result.strategy).toBe('none');
        expect(result.allocations).toEqual([]);
        expect(result.leftoverAmount).toBe(41);
    });

    it('si el monto exacto es solo del cargo de un usuario, igual lo encuentra dentro del pool combinado', async () => {
        const db = makeDb([
            chargeFor('carolina', { id: 'carolina-aporte', amount: 20, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-aporte', amount: 20, due_date: '2026-07-15' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocationForCandidates(['carolina', 'ismael'], 'group-1', 20, NOW);

        expect(result.strategy).toBe('exact_match');
        expect(result.fullyCoveredChargeIds).toHaveLength(1);
        expect(result.ambiguousExactMatch).toBe(true);
    });

    it('typeFilterByUser: restringe los cargos de un usuario al tipo mencionado en el texto (ej. "el préstamo es de Ismael")', async () => {
        // Ismael tiene un aporte de $20 Y un préstamo de $60 pendientes -- sin la pista
        // de tipo, $60 también calzaría exacto contra su aporte+algo más y sería
        // ambiguo. Con la pista "préstamo", solo su loan_payment entra al pool.
        const db = makeDb([
            chargeFor('carolina', { id: 'carolina-aporte', amount: 20, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-aporte', type: 'fee', amount: 20, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-gestion', type: 'adminFee', amount: 40, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-prestamo', type: 'loan_payment', amount: 60, due_date: '2026-07-15' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocationForCandidates(
            ['carolina', 'ismael'], 'group-1', 80, NOW, undefined, { ismael: ['loan_payment'] },
        );

        expect(result.strategy).toBe('exact_match');
        expect(result.fullyCoveredChargeIds.sort()).toEqual(['carolina-aporte', 'ismael-prestamo']);
        // El aporte y la gestión de Ismael quedaron afuera del pool -- nunca se
        // consideraron para esta combinación, aunque numéricamente hubieran calzado.
        expect(result.allocations.find((a) => a.chargeId === 'ismael-aporte')).toBeUndefined();
        expect(result.allocations.find((a) => a.chargeId === 'ismael-gestion')).toBeUndefined();
    });

    it('typeFilterByUser: un usuario sin entrada en el mapa sigue considerando todos sus tipos (opt-in, no global)', async () => {
        const db = makeDb([
            chargeFor('carolina', { id: 'carolina-gestion', type: 'adminFee', amount: 21, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-prestamo', type: 'loan_payment', amount: 20, due_date: '2026-07-15' }),
        ]);
        const service = new AllocationService(db);

        // typeFilterByUser solo trae una entrada para Ismael -- Carolina no tiene
        // restricción y su cargo 'adminFee' (no 'fee') igual debe poder entrar.
        const result = await service.buildAllocationForCandidates(
            ['carolina', 'ismael'], 'group-1', 41, NOW, undefined, { ismael: ['loan_payment'] },
        );

        expect(result.strategy).toBe('exact_match');
        expect(result.fullyCoveredChargeIds.sort()).toEqual(['carolina-gestion', 'ismael-prestamo']);
    });
});

describe('AllocationService.buildAllocationFromExplicitAmounts', () => {
    function chargeFor(userId: string, overrides: Partial<{ id: string; type: string; amount: number; paid_amount: number; due_date: string; status: string }> = {}) {
        return { ...charge(overrides), user_id: userId };
    }

    // buildAllocationFromExplicitAmounts llama a buildAllocation() una vez POR
    // PERSONA -- a diferencia del resto de tests de este archivo (siempre un solo
    // usuario), acá el mock SÍ necesita filtrar por user_id como haría la query real
    // (`WHERE user_id = $1`), si no, cada llamada vería los cargos de ambas personas
    // mezclados y el resultado dependería del orden del array en vez del usuario pedido.
    function makeDbFilteredByUser(charges: any[], moduleConfig: any = {}) {
        const query = jest.fn((sql: string, params?: any[]) => {
            if (sql.includes('FROM savings_groups')) {
                return Promise.resolve({ rows: [{ modules_config: moduleConfig }] });
            }
            if (sql.includes('FROM charges')) {
                const userId = params?.[0];
                return Promise.resolve({ rows: charges.filter((c) => c.user_id === userId) });
            }
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query } as any;
    }

    it('no decide entre dos cargos del mismo socio solo porque se declaró su importe', async () => {
        const db = makeDbFilteredByUser([
            chargeFor('carolina', { id: 'cuota', type: 'fee', amount: 20 }),
            chargeFor('carolina', { id: 'agasajo', type: 'agasajo', amount: 20 }),
        ]);
        const result = await new AllocationService(db).buildAllocationFromExplicitAmounts(
            [{ userId: 'carolina', amount: 20 }], 'group-1', NOW,
        );
        expect(result.strategy).toBe('none');
        expect(result.allocations).toEqual([]);
    });

    it('si cada monto declarado calza exacto contra los cargos de esa persona, arma la asignación combinada', async () => {
        const db = makeDbFilteredByUser([
            chargeFor('carolina', { id: 'carolina-aporte', amount: 20.5, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-aporte', amount: 20.5, due_date: '2026-07-15' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocationFromExplicitAmounts(
            [{ userId: 'carolina', amount: 20.5 }, { userId: 'ismael', amount: 20.5 }], 'group-1', NOW,
        );

        expect(result.strategy).toBe('exact_match');
        expect(result.fullyCoveredChargeIds.sort()).toEqual(['carolina-aporte', 'ismael-aporte']);
        expect(result.allocations.find((a) => a.chargeId === 'ismael-aporte')?.userId).toBe('ismael');
        expect(result.leftoverAmount).toBe(0);
    });

    it('si el monto declarado de UNA persona no calza exacto, descarta todo el intento (nunca aplica "la mitad")', async () => {
        const db = makeDbFilteredByUser([
            chargeFor('carolina', { id: 'carolina-aporte', amount: 20.5, due_date: '2026-07-15' }),
            chargeFor('ismael', { id: 'ismael-aporte', amount: 25, due_date: '2026-07-15' }), // no calza con el monto declarado (20.5)
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocationFromExplicitAmounts(
            [{ userId: 'carolina', amount: 20.5 }, { userId: 'ismael', amount: 20.5 }], 'group-1', NOW,
        );

        expect(result.strategy).toBe('none');
        expect(result.allocations).toEqual([]);
    });
});

 describe('AllocationService preserved fine rules', () => {
    it('covers the original fine even after the group changes or disables the module', async () => {
        const db = makeDb([{ ...charge({ due_date: '2026-07-01' }), rules_config: { fees: { fineType: 'fixed', fineAmount: 3 } } }], { fees: { enabled: false, fineType: 'fixed', fineAmount: 99 } });
        const result = await new AllocationService(db).buildAllocation('user-1', 'group-1', 23, NOW);
        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 23, fine: 3 }]);
        expect(result.leftoverAmount).toBe(0);
    });
    it('keeps an empty snapshot free of fines after new rules are configured', async () => {
        const db = makeDb([{ ...charge({ due_date: '2026-07-01' }), rules_config: {} }], { fees: { fineType: 'fixed', fineAmount: 99 } });
        const result = await new AllocationService(db).buildAllocation('user-1', 'group-1', 20, NOW);
        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
    });
 });
