import { describe, expect, it } from 'vitest';
import { about, cashChart, exclusionText, goalBar, memberGoalStatus, nearestMonth, optionTitle, sortMembers, type CashPoint, type MemberGoal } from './loanSuggestions';

const member = (over: Partial<MemberGoal>): MemberGoal => ({
    userId: 'u', fullName: 'Vera - Ana', firstName: 'Ana', status: 'active',
    attributed: 30, ownPaid: 5, ownPending: 0, goal: 19.5, gap: 14.5,
    reaches: false, excluded: null, suggested: true, noCash: false,
    options: [{ amount: 150, termMonths: 2, interest: 15, monthly: 82.5, reachesGoal: true }],
    payoutIfReach: 31.2, payoutIfNot: 10.3, monthIndex: 5,
    ...over,
});

describe('textos', () => {
    it('opción y montos estimados', () => {
        expect(optionTitle({ amount: 150, termMonths: 2, interest: 15, monthly: 82.5, reachesGoal: true })).toBe('$150 a 2 meses');
        expect(optionTitle({ amount: 1300, termMonths: 1, interest: 65, monthly: 1365, reachesGoal: true })).toBe('$1,300 a 1 mes');
        expect(about(31.2)).toBe('$31');
        expect(about(null)).toBe('$0');
    });

    it('motivos para el socio y para el admin', () => {
        expect(exclusionText('overdue', 'member')).toContain('Primero ponte al día');
        expect(exclusionText('overdue', 'admin')).toBe('Tiene algo vencido');
        expect(exclusionText(null, 'member')).toBeNull();
    });

    it('estado de cada socio en la lista', () => {
        expect(memberGoalStatus(member({ reaches: true }))).toEqual({ label: 'Llega', tone: 'ok' });
        expect(memberGoalStatus(member({ excluded: 'failed_months' })).tone).toBe('off');
        expect(memberGoalStatus(member({ suggested: false, noCash: true })).label).toBe('Sin dinero este mes');
        expect(memberGoalStatus(member({}))).toEqual({ label: 'Sugerido', tone: 'gap' });
    });

    it('orden: primero a quien más le falta, luego excluidos, al final los que llegan', () => {
        const list = sortMembers([
            member({ userId: 'a', fullName: 'A', reaches: true, gap: 0 }),
            member({ userId: 'b', fullName: 'B', gap: 3 }),
            member({ userId: 'c', fullName: 'C', excluded: 'overdue', gap: 20 }),
            member({ userId: 'd', fullName: 'D', gap: 10 }),
        ]);
        expect(list.map((m) => m.userId)).toEqual(['d', 'b', 'c', 'a']);
    });
});

describe('goalBar', () => {
    it('pagado y por pagar frente a la meta', () => {
        expect(goalBar({ ownPaid: 5, ownPending: 5, goal: 20 })).toEqual({ paid: 25, pending: 25, marker: 100 });
    });

    it('si ya pasó la meta, la barra llega al final y la marca queda antes', () => {
        expect(goalBar({ ownPaid: 40, ownPending: 0, goal: 20 })).toEqual({ paid: 100, pending: 0, marker: 50 });
    });
});

describe('cashChart', () => {
    const points: CashPoint[] = [
        { monthIndex: 0, kind: 'actual', base: 100, withSuggestions: null },
        { monthIndex: 1, kind: 'today', base: 500, withSuggestions: 500 },
        { monthIndex: 2, kind: 'projected', base: 900, withSuggestions: 400 },
        { monthIndex: 11, kind: 'projected', base: 2900, withSuggestions: 2700 },
    ];
    const box = { left: 0, right: 110, top: 0, bottom: 100 };

    it('escala redonda que cubre el máximo, con marcas parejas', () => {
        const chart = cashChart(points, box);
        expect(chart.yMax).toBe(3000);
        expect(chart.ticks).toEqual([0, 1000, 2000, 3000]);
        expect(chart.y(3000)).toBe(0);
        expect(chart.y(-50)).toBe(100);
    });

    it('lo real llega hasta hoy y las proyecciones salen de hoy', () => {
        const chart = cashChart(points, box);
        expect(chart.actualPath.startsWith('M0.0,')).toBe(true);
        expect(chart.projectedPath.startsWith(`M10.0,${chart.y(500).toFixed(1)}`)).toBe(true);
        expect(chart.suggestionsPath).toContain(`L20.0,${chart.y(400).toFixed(1)}`);
        expect(chart.last).toEqual({ base: 2900, withSuggestions: 2700 });
    });

    it('sin sugerencias no dibuja esa línea', () => {
        expect(cashChart(points.map((p) => ({ ...p, withSuggestions: null })), box).suggestionsPath).toBe('');
    });

    it('mes más cercano al dedo', () => {
        expect(nearestMonth(54, box)).toBe(5);
        expect(nearestMonth(-20, box)).toBe(0);
        expect(nearestMonth(500, box)).toBe(11);
    });
});
