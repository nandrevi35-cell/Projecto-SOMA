import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { calculateFineFromDays, calculateDaysOverdue, checkOverdue, computeLoanSplit } from './financialUtils';
import type { Fee } from '@/app/admin/groups/[slug]/types';

// Verifica que las formulas de dinero del FRONTEND produzcan exactamente los mismos
// numeros que los vectores dorados compartidos (shared/fine-vectors.json). La suite
// gemela del backend (backend/src/notifications/fine-parity.spec.ts) verifica lo mismo
// contra SU copia. Si una copia se modifica y la otra no, uno de los dos lados se pone
// rojo en CI -- garantia de que financialUtils.ts y fine-utils.ts no diverjan en
// silencio. Se lee el JSON por fs (no import) para no depender de rootDir al cruzar
// fuera de src.
function loadVectors(): any {
    let dir = process.cwd();
    for (let i = 0; i < 6; i++) {
        const p = path.join(dir, 'shared', 'fine-vectors.json');
        if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
        dir = path.dirname(dir);
    }
    throw new Error(`shared/fine-vectors.json no encontrado subiendo desde ${process.cwd()}`);
}

const vectors = loadVectors();

describe('paridad frontend con vectores dorados compartidos', () => {
    it.each(vectors.fineFromDays)('calculateFineFromDays: $name', (...args: any[]) => {
        const v = args[0];
        expect(calculateFineFromDays(v.base, v.days, v.config)).toBeCloseTo(v.expected, 6);
    });

    it.each(vectors.daysOverdue)('calculateDaysOverdue: $name', (...args: any[]) => {
        const v = args[0];
        expect(calculateDaysOverdue(new Date(v.due), new Date(v.cur))).toBe(v.expected);
    });

    it.each(vectors.overdue)('checkOverdue: $name', (...args: any[]) => {
        const v = args[0];
        const fee = { type: v.type, status: v.status, due_date: v.due_date } as unknown as Fee;
        expect(checkOverdue(fee, new Date(v.currentTime))).toBe(v.expected);
    });

    it.each(vectors.loanSplit)('computeLoanSplit: $name', (...args: any[]) => {
        const v = args[0];
        const split = computeLoanSplit({ amount: v.amount, interest_rate: v.interest_rate, term_months: v.term_months });
        expect(split.capitalPerMonth).toBeCloseTo(v.capitalPerMonth, 6);
        expect(split.interestPerMonth).toBeCloseTo(v.interestPerMonth, 6);
        expect(split.totalPerMonth).toBeCloseTo(v.totalPerMonth, 6);
    });
});
