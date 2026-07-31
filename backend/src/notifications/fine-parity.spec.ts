import * as fs from 'fs';
import * as path from 'path';
import { calculateFineFromDays, calculateDaysOverdue, checkOverdue } from './fine-utils';
import { computeLoanSplit } from '../charges/loan-math';

// Verifica que las formulas de dinero del BACKEND produzcan exactamente los mismos
// numeros que los vectores dorados compartidos (shared/fine-vectors.json). La suite
// gemela del frontend (frontend/src/utils/fine-parity.test.ts) verifica lo mismo contra
// SU copia de las formulas. Si una copia se modifica y la otra no, uno de los dos lados
// se pone rojo en CI -- esa es la garantia de que fine-utils.ts y financialUtils.ts no
// diverjan en silencio (la clase de bug que el CLAUDE.md advertia "mantener en sync a
// mano"). Se lee el JSON por fs (no import) para no depender de rootDir/moduleResolution
// al cruzar fuera de src.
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

describe('paridad backend con vectores dorados compartidos', () => {
    it.each(vectors.fineFromDays)('calculateFineFromDays: $name', (v: any) => {
        expect(calculateFineFromDays(v.base, v.days, v.config)).toBeCloseTo(v.expected, 6);
    });

    it.each(vectors.daysOverdue)('calculateDaysOverdue: $name', (v: any) => {
        expect(calculateDaysOverdue(new Date(v.due), new Date(v.cur))).toBe(v.expected);
    });

    it.each(vectors.overdue)('checkOverdue: $name', (v: any) => {
        const charge = { type: v.type, status: v.status, due_date: v.due_date };
        expect(checkOverdue(charge, new Date(v.currentTime))).toBe(v.expected);
    });

    it.each(vectors.loanSplit)('computeLoanSplit: $name', (v: any) => {
        const split = computeLoanSplit({ amount: v.amount, interest_rate: v.interest_rate, term_months: v.term_months });
        expect(split.capitalPerMonth).toBeCloseTo(v.capitalPerMonth, 6);
        expect(split.interestPerMonth).toBeCloseTo(v.interestPerMonth, 6);
        expect(split.totalPerMonth).toBeCloseTo(v.totalPerMonth, 6);
    });
});
