import { BadRequestException } from '@nestjs/common';
import { GroupsService } from './groups.service';
import { policyForCycle } from './annual-policy';
import type { DatabaseService } from '../database.service';
import type { TimeService } from '../time/time.service';
import type { ChargesService } from '../charges/charges.service';

const base = { thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50 };

describe('policyForCycle (premios por desempeño, docs/ahorro-extra.md §2.9)', () => {
    it('un grupo sin bolsas no lleva premios: la clave se descarta', () => {
        expect(policyForCycle({ ...base, rewardPercent: 10 }, false)).toEqual(base);
    });

    it('un grupo con bolsas siempre la trae, 0 si no se fijó', () => {
        expect(policyForCycle(base, true)).toEqual({ ...base, rewardPercent: 0 });
        expect(policyForCycle({ ...base, rewardPercent: 12.5 }, true)).toEqual({ ...base, rewardPercent: 12.5 });
    });
});

describe('GroupsService.updateAnnualPolicy con premios', () => {
    function setup(cycleYear: number) {
        const writes: unknown[][] = [];
        const client = {
            query: jest.fn((sql: string, params?: unknown[]) => {
                if (sql.includes('UPDATE savings_groups SET annual_rules')) writes.push(params ?? []);
                if (sql.includes('SELECT id, cycle_year, capital_books FROM savings_groups')) return Promise.resolve({ rows: [{ id: 'g1', cycle_year: cycleYear, capital_books: cycleYear >= 2027 }] });
                if (sql.includes('annual_rules_locked FROM savings_groups')) return Promise.resolve({ rows: [{ id: 'g1', annual_rules_locked: false }] });
                return Promise.resolve({ rows: [] });
            }),
            release: jest.fn(),
        };
        const db = { getClient: () => Promise.resolve(client) } as unknown as DatabaseService;
        const service = new GroupsService(db, {} as TimeService, {} as ChargesService);
        return { service, writes };
    }

    it('guarda el porcentaje en un grupo 2027', async () => {
        const { service, writes } = setup(2027);
        await service.updateAnnualPolicy('g1', { ...base, rewardPercent: 10 }, 'admin');
        expect(writes).toEqual([[{ ...base, rewardPercent: 10 }, 'g1']]);
    });

    it('rechaza premios en un grupo 2026 sin escribir nada', async () => {
        const { service, writes } = setup(2026);
        await expect(service.updateAnnualPolicy('g1', { ...base, rewardPercent: 10 }, 'admin')).rejects.toBeInstanceOf(BadRequestException);
        expect(writes).toEqual([]);
    });

    it('en un grupo 2026 las normas de siempre se guardan igual que antes', async () => {
        const { service, writes } = setup(2026);
        await service.updateAnnualPolicy('g1', base, 'admin');
        expect(writes).toEqual([[base, 'g1']]);
    });
});
