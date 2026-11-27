import { describe, expect, it } from 'vitest';
import { agasajoNote, closeoutLines, deliveredShare, type MemberCloseout } from './memberCloseout';

const base: NonNullable<MemberCloseout['member']> = {
    feeRefund: 220, interestRefund: 19.65, agasajoRefund: 0, agasajoEligible: 20, extraRefund: 0, rewardAmount: 0,
    recoveryAmount: 0, suspensionWithheld: 0, capital: null, entitlement: 239.65, paid: 100, remaining: 139.65, paymentStatus: 'partial',
};

describe('el cierre en el panel del socio', () => {
    it('muestra solo lo que recibe, una vez cada concepto', () => {
        expect(closeoutLines(base).map((l) => [l.key, l.amount])).toEqual([['fee', 220], ['interest', 19.65]]);
        expect(closeoutLines({ ...base, extraRefund: 109, rewardAmount: 66.67 }).map((l) => l.key)).toEqual(['fee', 'extra', 'interest', 'reward']);
    });

    it('explica cuando su agasajo no se devuelve', () => {
        expect(agasajoNote(base)).toBe('Tu aporte al agasajo ($20.00) no se devuelve este año: así lo decidió el grupo.');
        expect(agasajoNote({ ...base, agasajoRefund: 20 })).toBeNull();
        expect(agasajoNote({ ...base, agasajoEligible: 0 })).toBeNull();
    });

    it('la barra de lo recibido no se sale de 0–100', () => {
        expect(deliveredShare(base)).toBeCloseTo(41.73, 1);
        expect(deliveredShare({ ...base, paid: 999 })).toBe(100);
        expect(deliveredShare({ ...base, entitlement: 0 })).toBe(0);
    });
});
