import type { AnnualPolicy } from '../groups/annual-policy';
import { describeCloseoutInterest } from './annual-closeout-interest';
import {
  calculateInterestDistribution,
  InterestParticipant,
} from './interest-distribution-calculator';
import { buildAnnualCloseoutMessage } from './annual-closeout-message';

const participant = (
  userId: string,
  interestGenerated: number,
  status = 'active',
): InterestParticipant => ({
  userId,
  fullName: `Apellido - ${userId}`,
  status,
  interestGenerated,
  interestPending: 999,
  feeContributions: 100,
  agasajoContributions: 0,
  ahorro: 100,
});

function example(
  participants: InterestParticipant[],
  fund: number,
  userId = 'a',
  policy?: AnnualPolicy,
) {
  const scenario = calculateInterestDistribution(
    participants,
    fund,
    false,
    policy,
  );
  const details = describeCloseoutInterest(scenario);
  const members = scenario.distribution.map((m) => ({
    ...m,
    feeRefund: m.feeContributions,
    agasajoRefund: 0,
    interestRefund: m.payout,
    interestBreakdown: details.get(m.userId),
  }));
  const member = members.find((m) => m.userId === userId)!;
  const message = buildAnnualCloseoutMessage({
    groupName: 'SOMA',
    year: 2026,
    member,
    groupMembers: members,
    amount: member.feeRefund + member.interestRefund,
    feeAmount: member.feeRefund,
    interestAmount: member.interestRefund,
    agasajoAmount: 0,
    paidTotal: 0,
    paidAt: new Date('2026-12-20T18:00:00Z'),
    reference: 'PREVIEW',
    isDraft: true,
  });
  return { scenario, details, message };
}

describe('closeout interest explanation', () => {
  it('explains the personal threshold and exact pool released by nonqualifiers', () => {
    const { details, message } = example(
      [participant('a', 65), participant('b', 20)],
      200,
    );
    expect(details.get('a')).toMatchObject({
      attributedInterest: 100,
      personalThreshold: 65,
      ownInterest: 65,
      reachesThreshold: true,
      thresholdExtra: 70,
      group: {
        nonQualifierCount: 1,
        qualifierCount: 1,
        nonQualifierBase: 100,
        nonQualifierAward: 30,
        thresholdPool: 70,
      },
    });
    expect(message).toContain('Por tus aportes: $100,00 por cuotas = $100,00');
    expect(message).toContain(
      'Cumpliste el 65 %: tus préstamos generaron $65,00 de interés; necesitabas $65,00',
    );
    expect(message).toContain(
      'Extra por cumplir: +$70,00. 1 socio no cumplió; $70,00 se repartieron entre 1 socio que sí cumplió',
    );
    expect(message).toContain('Tu interés: $100,00 + $70,00 = $170,00');
    expect(message).not.toContain('$30,00');
    expect(message).not.toContain('$999,00');
    expect(message).not.toMatch(/suspensión|multas|transferencia/i);
  });

  it('explains why a nonqualifier receives own interest plus the group bonus', () => {
    const { message } = example(
      [participant('a', 65), participant('b', 20)],
      200,
      'b',
    );
    expect(message).toContain(
      'No alcanzaste el 65 %: tus préstamos generaron $20,00 de interés; necesitabas $65,00',
    );
    expect(message).toContain(
      'Tu interés por esta regla: $20,00 generado por tus préstamos + $10,00 de bonificación',
    );
    expect(message).toContain('Tu interés: $20,00 + $10,00 = $30,00');
    expect(message).not.toContain('Extra por cumplir');
    expect(message).not.toContain('$70,00 se repartieron');
  });

  it('separates the threshold pool from suspension redistribution and reconciles every cent', () => {
    const participants = [
      participant('a', 100),
      participant('b', 100, 'suspended'),
      participant('c', 20),
    ];
    const { scenario, details, message } = example(participants, 300.01);
    const a = details.get('a')!;
    expect(a.group.thresholdPool).toBe(70);
    expect(a.group.suspensionPool).toBe(67.5);
    expect(message).toContain(
      'Tu interés: $100,01 + $35,00 + $67,50 = $202,51',
    );
    expect(message).toContain(
      'Extra de intereses retenidos a suspendidos: +$67,50. A 1 socio suspendido se le retuvo $67,50',
    );
    for (const m of scenario.distribution) {
      const d = details.get(m.userId)!;
      const base = d.reachesThreshold
        ? d.attributedInterest + d.thresholdExtra
        : d.ownInterest + d.bonus;
      expect(
        Math.round(
          (base - m.suspensionWithheld + m.suspensionRedistribution) * 100,
        ),
      ).toBe(Math.round(m.payout * 100));
    }
    expect(
      Math.round(
        scenario.distribution.reduce((total, m) => total + m.payout, 0) * 100,
      ),
    ).toBe(30001);
    const suspended = example(participants, 300.01, 'b').message;
    expect(suspended).toContain('Ajuste por suspensión: −$67,50');
    expect(suspended).toContain(
      'Tu interés: $100,00 + $35,00 − $67,50 = $67,50',
    );
  });

  it('does not claim redistribution when nobody qualifies', () => {
    const { message, details } = example(
      [participant('a', 0), participant('b', 0)],
      200,
    );
    expect(details.get('a')!.group.thresholdPool).toBe(0);
    expect(message).toContain('Ningún socio cumplió el 65 %');
    expect(message).toContain('Tu interés: $100,00 = $100,00');
    expect(message).not.toContain('Extra por cumplir');
  });

  it('explains proportional fallback when proposed bonuses would reduce qualifying shares', () => {
    const { message } = example(
      [participant('a', 100), { ...participant('b', 0), feeContributions: 1 }],
      100,
    );
    expect(message).toContain(
      'El fondo no alcanzaba para pagar las bonificaciones',
    );
    expect(message).not.toContain('Extra por cumplir');
    expect(message).toContain('Tu interés: $99,01 = $99,01');
  });

  it('retains the historical agasajo contribution even when agasajo will not be returned', () => {
    const { message, details } = example(
      [
        { ...participant('a', 100), agasajoContributions: 100 },
        participant('b', 50),
      ],
      90,
    );
    expect(details.get('a')).toMatchObject({
      feeInterest: 30,
      agasajoInterest: 30,
      attributedInterest: 60,
      personalThreshold: 39,
    });
    expect(message).toContain(
      'Por tus aportes: $30,00 por cuotas + $30,00 por agasajo = $60,00',
    );
  });

  it('does not invent a 65% failure for a member without attributed interest', () => {
    const { message } = example(
      [{ ...participant('a', 30), feeContributions: 0 }],
      30,
    );
    expect(message).not.toContain('Tu cumplimiento');
    expect(message).not.toContain('No alcanzaste');
  });
});

describe('saved policy in closeout messages', () => {
  it('uses the snapshot percentages instead of the legacy defaults', () => {
    const { details, message } = example(
      [participant('a', 80), participant('b', 70, 'suspended')],
      200,
      'b',
      {
        thresholdPercent: 80,
        bonusPercent: 5,
        suspensionRetentionPercent: 25,
      },
    );
    expect(details.get('b')?.group.policy).toEqual({
      thresholdPercent: 80,
      bonusPercent: 5,
      suspensionRetentionPercent: 25,
    });
    expect(message).toContain('No alcanzaste el 80 %');
    expect(message).toContain('5 % del promedio del fondo');
    expect(message).toContain('25 % del interés asignado');
    expect(message).not.toContain('65 %');
    expect(message).not.toContain('50 %');
  });
});
