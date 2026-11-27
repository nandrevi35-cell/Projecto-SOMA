import { describe, expect, it } from 'vitest';
import { capitalReceipt, coveragePayload, interestFlowGeometry, interestLanes, manualCheck, receiptBars, rewardsPayload, type CloseoutCapital } from './closeoutCapital';

// Diego, del boceto del cierre 2027: cumple el 65 %, premiado y su parte del préstamo que no volvió
// la cubrió el Fondo SOMA.
const diego = {
    feeRefund: 240, agasajoRefund: 60, agasajoEligible: 60, interestRefund: 51.4, extraRefund: 109, rewardAmount: 66.67,
    capital: {
        buckets: {
            fee: { contributed: 240, earned: 36, rewardContribution: 3.6, lost: 9.5, covered: 9.5 },
            agasajo: { contributed: 60, earned: 14, rewardContribution: 1.4, lost: 0, covered: 0 },
            extra: { contributed: 100, earned: 10, rewardContribution: 1, lost: 0, covered: 0 },
        },
        rewardContribution: 6, interestPaid: 300, rewardReason: 'Repartido según el interés que pagó cada premiado',
    },
};

const capital: CloseoutCapital = {
    rewardPercent: 10, totalEarned: 1000,
    earnedByBucket: { fee: 520, agasajo: 230, extra: 210, soma: 40 },
    pool: 100, poolByBucket: { fee: 52, agasajo: 23, extra: 21, soma: 4 },
    somaEarned: 40, somaContribution: 4,
    rewards: { mode: null, winners: [], error: 'Elige a quién premiar', prizes: {} },
    ranking: [], ventures: [], fund: { before: 185.4, covered: 0, after: 185.4 }, openWithdrawals: 0, lateRecovery: 0,
};

describe('recibo del cierre 2027', () => {
    it('cada barra parte donde terminó la anterior y el total es lo que se entrega', () => {
        const { steps, total } = capitalReceipt(diego, { thresholdPercent: 65 });
        expect(total).toBe(527.07);
        expect(steps.map((s) => s.key)).toEqual(['fee', 'fee-lost', 'fee-covered', 'agasajo', 'extra', 'earned', 'pool', 'rules', 'reward']);
        expect(steps.find((s) => s.key === 'rules')).toMatchObject({ delta: 6.4, label: 'Normas del grupo: parte del sobrante' });
        steps.slice(1).forEach((s, i) => expect(s.from).toBe(steps[i].to));
    });

    it('quien no llega al umbral ve el ajuste en negativo', () => {
        const ana = { ...diego, interestRefund: 1.5, rewardAmount: 0 };
        const rules = capitalReceipt(ana, { thresholdPercent: 65 }).steps.find((s) => s.key === 'rules')!;
        expect(rules.delta).toBe(-43.5);
        expect(rules.label).toBe('Normas del grupo: no llegó al 65 %');
    });

    it('las barras nunca desaparecen y caben en el ancho', () => {
        const bars = receiptBars(capitalReceipt(diego, { thresholdPercent: 65 }).steps);
        expect(bars.every((b) => b.width >= 2 && b.left >= 0 && b.left + b.width <= 102)).toBe(true);
    });

    it('un socio 2026 (sin detalle de bolsas) no tiene recibo por bolsas', () => {
        expect(capitalReceipt({ feeRefund: 1, interestRefund: 1, agasajoRefund: 0, agasajoEligible: 0 }, { thresholdPercent: 65 }).steps).toEqual([]);
    });
});

describe('el interés del año', () => {
    it('reparte lo ganado entre premios, normas, extra y Fondo SOMA sin perder un centavo', () => {
        const lanes = interestLanes(capital, { thresholdPercent: 65, bonusPercent: 10 });
        expect(lanes.map((l) => [l.key, l.amount])).toEqual([['pool', 100], ['rules', 675], ['extra', 189], ['soma', 36]]);
        expect(lanes.reduce((s, l) => s + l.amount, 0)).toBe(capital.totalEarned);
    });

    it('sin premios no aparece el carril del fondo', () => {
        const none = { ...capital, rewardPercent: 0, pool: 0, poolByBucket: { fee: 0, agasajo: 0, extra: 0, soma: 0 }, somaContribution: 0 };
        expect(interestLanes(none, { thresholdPercent: 65, bonusPercent: 10 }).map((l) => l.key)).toEqual(['rules', 'extra', 'soma']);
    });

    it('las cintas salen de cada bolsa y llenan exacto cada destino', () => {
        const geo = interestFlowGeometry(capital, 330);
        expect(geo.top.map((t) => t.key)).toEqual(['fee', 'agasajo', 'extra', 'soma']);
        for (const dest of geo.bottom) {
            const filled = geo.ribbons.filter((rb) => rb.to[0] >= dest.x - 0.01 && rb.to[1] <= dest.x + dest.w + 0.01)
                .reduce((s, rb) => s + (rb.to[1] - rb.to[0]), 0);
            expect(filled).toBeCloseTo(dest.w, 5);
        }
    });
});

describe('cuerpos de premios y cobertura (DTO estricto)', () => {
    it('cada modo manda solo sus campos', () => {
        expect(rewardsPayload('proportional', ['a', 'b'], { a: '70' })).toEqual({ mode: 'proportional', winners: [{ userId: 'a' }, { userId: 'b' }] });
        expect(rewardsPayload('manual_percent', ['a', 'b'], { a: '70', b: '30,5' })).toEqual({ mode: 'manual_percent', winners: [{ userId: 'a', percent: 70 }, { userId: 'b', percent: 30.5 }] });
        expect(rewardsPayload('manual_amount', ['a'], { a: '66.666' })).toEqual({ mode: 'manual_amount', winners: [{ userId: 'a', amount: 66.67 }] });
    });

    it('avisa si lo escrito a mano no suma', () => {
        expect(manualCheck('manual_percent', ['a', 'b'], { a: 70, b: 30 }, 100).ok).toBe(true);
        expect(manualCheck('manual_percent', ['a', 'b'], { a: 70, b: 20 }, 100)).toEqual({ ok: false, text: 'Suman 90 %: deben ser 100 %' });
        expect(manualCheck('manual_amount', ['a'], { a: 99.99 }, 100).ok).toBe(false);
        expect(manualCheck('equal', [], {}, 100).ok).toBe(true);
    });

    it('la cobertura va como lista de clave y monto', () => {
        expect(coveragePayload({ 'loan:x': 120, 'activity:y': -3 })).toEqual({ coverage: [{ key: 'loan:x', amount: 120 }, { key: 'activity:y', amount: 0 }] });
    });
});
