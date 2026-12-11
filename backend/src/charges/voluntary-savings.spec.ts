import { VOLUNTARY_MIN_SURPLUS, voluntarySavingsPeriod } from './voluntary-savings';

const group = (fees: Record<string, unknown> | undefined, cycle_year = 2026) => ({ cycle_year, modules_config: fees ? { fees } : {} });
// 9 de diciembre de 2026, 19:10 en Ecuador (el comprobante real de Lorena).
const dec9 = new Date('2026-12-10T00:10:00Z');

describe('voluntarySavingsPeriod', () => {
    it('diciembre del año del grupo, con «Sin cuota en diciembre»', () => {
        expect(voluntarySavingsPeriod(group({ enabled: true, skipDecember: true }), dec9)).toBe('2026-12');
    });

    it('usa el día de Ecuador, no el de UTC', () => {
        // 1 de diciembre 01:00 UTC todavía es 30 de noviembre en Ecuador.
        expect(voluntarySavingsPeriod(group({ enabled: true, skipDecember: true }), new Date('2026-12-01T01:00:00Z'))).toBeNull();
        // 1 de enero 03:00 UTC todavía es 31 de diciembre en Ecuador.
        expect(voluntarySavingsPeriod(group({ enabled: true, skipDecember: true }), new Date('2027-01-01T03:00:00Z'))).toBe('2026-12');
    });

    it('no aplica si el grupo cobra la cuota de diciembre o no tiene cuotas', () => {
        expect(voluntarySavingsPeriod(group({ enabled: true, skipDecember: false }), dec9)).toBeNull();
        expect(voluntarySavingsPeriod(group({ enabled: true }), dec9)).toBeNull();
        expect(voluntarySavingsPeriod(group({ enabled: false, skipDecember: true }), dec9)).toBeNull();
        expect(voluntarySavingsPeriod(group(undefined), dec9)).toBeNull();
    });

    it('solo en diciembre del año del grupo', () => {
        expect(voluntarySavingsPeriod(group({ enabled: true, skipDecember: true }, 2027), dec9)).toBeNull();
        expect(voluntarySavingsPeriod(group({ enabled: true, skipDecember: true }), new Date('2026-11-20T15:00:00Z'))).toBeNull();
    });

    it('un sobrante de centavos no es ahorro', () => {
        expect(VOLUNTARY_MIN_SURPLUS).toBe(1);
    });
});
