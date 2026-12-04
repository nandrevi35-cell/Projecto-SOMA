// Cálculo puro de una meta de ahorro: cuánto falta, cuántos meses quedan y cuánto apartar cada mes.
// En centavos enteros (`money.ts`); el monto mensual se redondea HACIA ARRIBA al centavo para que,
// apartándolo cada mes, la meta se cumpla a tiempo.

import { fromCents, toCents } from '../common/money';

export interface GoalPlan {
    saved: number;
    remaining: number;
    /** 0 a 1. */
    progress: number;
    achieved: boolean;
    /** Meses en los que todavía se puede apartar, contando el actual (null si la meta no tiene fecha). */
    monthsLeft: number | null;
    /** Cuánto apartar cada mes para llegar a tiempo (null sin fecha o ya cumplida). */
    perMonth: number | null;
    /** La fecha ya pasó sin completar la meta. */
    late: boolean;
}

/** Meses desde el de `today` hasta el de `targetOn`, ambos incluidos (dic → mar = 4). */
export function monthsUntil(today: string, targetOn: string): number {
    const [ty, tm] = today.split('-').map(Number);
    const [gy, gm] = targetOn.split('-').map(Number);
    return (gy - ty) * 12 + (gm - tm) + 1;
}

export function goalPlan(input: { target: number | string; saved: number | string; targetOn?: string | null; today: string }): GoalPlan {
    const targetCents = toCents(input.target);
    const savedCents = Math.max(0, toCents(input.saved));
    const remainingCents = Math.max(0, targetCents - savedCents);
    const achieved = remainingCents === 0;
    const progress = targetCents > 0 ? Math.min(1, savedCents / targetCents) : 0;
    const base = { saved: fromCents(savedCents), remaining: fromCents(remainingCents), progress, achieved };
    if (!input.targetOn) return { ...base, monthsLeft: null, perMonth: null, late: false };
    const targetOn = input.targetOn.slice(0, 10);
    const late = !achieved && targetOn < input.today;
    const monthsLeft = Math.max(0, monthsUntil(input.today, targetOn));
    if (achieved) return { ...base, monthsLeft, perMonth: null, late: false };
    const perMonth = monthsLeft > 0 && !late ? fromCents(Math.ceil(remainingCents / monthsLeft)) : fromCents(remainingCents);
    return { ...base, monthsLeft, perMonth, late };
}
