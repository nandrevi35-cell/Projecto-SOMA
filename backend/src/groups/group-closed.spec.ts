import { isGroupClosed, openGroupSql } from './group-closed';

describe('grupo cerrado', () => {
    it('se cierra al terminar su año (hora de Ecuador) o al congelar su cierre anual', () => {
        const dec31night = new Date('2027-01-01T04:00:00Z'); // 23:00 del 31 dic en Ecuador
        const jan1 = new Date('2027-01-01T06:00:00Z'); // 1:00 del 1 de enero
        expect(isGroupClosed({ cycleYear: 2026, closeoutFrozen: false }, dec31night)).toBe(false);
        expect(isGroupClosed({ cycleYear: 2026, closeoutFrozen: false }, jan1)).toBe(true);
        expect(isGroupClosed({ cycleYear: 2026, closeoutFrozen: true }, new Date('2026-12-20T15:00:00Z'))).toBe(true);
        expect(isGroupClosed({ cycleYear: 2027, closeoutFrozen: false }, jan1)).toBe(false);
    });

    it('la condición SQL mira el año del ciclo y el cierre congelado de ESE año', () => {
        const sql = openGroupSql('g');
        expect(sql).toContain("g.cycle_year >= EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'America/Guayaquil'))");
        expect(sql).toContain("closed_ac.year = g.cycle_year AND closed_ac.status = 'frozen'");
    });
});
