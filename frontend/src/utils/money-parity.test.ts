import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { roundMoney, splitCents, toCents } from './money';

// Ata frontend/src/utils/money.ts a los vectores compartidos; la suite gemela
// backend/src/common/money-parity.spec.ts hace lo mismo con la copia del backend.
interface RoundVector { name: string; value: number | string; expected: number }
interface SplitVector { name: string; totalCents: number; parts: number; expected: number[] }
interface MoneyVectors { roundToCents: RoundVector[]; splitCents: SplitVector[] }

function loadVectors(): MoneyVectors {
    let dir = process.cwd();
    for (let i = 0; i < 6; i++) {
        const p = path.join(dir, 'shared', 'fine-vectors.json');
        if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')) as MoneyVectors;
        dir = path.dirname(dir);
    }
    throw new Error(`shared/fine-vectors.json no encontrado subiendo desde ${process.cwd()}`);
}
const vectors = loadVectors();

describe('money (paridad con shared/fine-vectors.json)', () => {
    for (const v of vectors.roundToCents) {
        it(`roundMoney: ${v.name}`, () => {
            expect(roundMoney(v.value)).toBe(v.expected);
            expect(toCents(v.value)).toBe(Math.round(v.expected * 100));
        });
    }

    for (const v of vectors.splitCents) {
        it(`splitCents: ${v.name}`, () => {
            const parts = splitCents(v.totalCents, v.parts);
            expect(parts).toEqual(v.expected);
            expect(parts.reduce((a, b) => a + b, 0)).toBe(v.totalCents);
        });
    }

    it('valores no numéricos dan NaN (igual que el roundCents anterior)', () => {
        expect(toCents(Number.NaN)).toBeNaN();
        expect(toCents('abc')).toBeNaN();
    });
});
