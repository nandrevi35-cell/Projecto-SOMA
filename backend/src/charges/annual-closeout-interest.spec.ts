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
) {
  const scenario = calculateInterestDistribution(participants, fund, false);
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
    expect(message).toContain('Mínimo requerido: $65,00 (65 % de $100,00');
    expect(message).toContain('Cumpliste:');
    expect(message).toContain('La diferencia de $70,00');
    expect(message).toContain('Tu adicional por cumplir: +$70,00');
    expect(message).toContain('Tu interés final: $100,00 + $70,00 = $170,00');
    expect(message).not.toContain('$999,00');
    expect(message).not.toMatch(/suspensión|multas|transferencia/i);
  });

  it('explains why a nonqualifier receives own interest plus the group bonus', () => {
    const { message } = example(
      [participant('a', 65), participant('b', 20)],
      200,
      'b',
    );
    expect(message).toContain('No alcanzaste el mínimo; faltaron $45,00');
    expect(message).toContain(
      'Tu asignación: $20,00 de interés propio + $10,00 de bonificación',
    );
    expect(message).toContain(
      '10 % del promedio del fondo ($200,00 entre 2 socios)',
    );
    expect(message).toContain('Tu interés final: $20,00 + $10,00 = $30,00');
    expect(message).not.toContain('Tu adicional por cumplir');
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
      'Tu interés final: $100,01 + $35,00 + $67,50 = $202,51',
    );
    expect(message).toContain(
      'Socios suspendidos con retención: 1. Se redistribuyeron $67,50 entre quienes siguen activos y cumplieron el 65 %: 1 socio.',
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
    expect(suspended).toContain('Retención del 50 % por suspensión: −$67,50');
    expect(suspended).toContain(
      'Tu interés final: $100,00 + $35,00 − $67,50 = $67,50',
    );
  });

  it('does not claim redistribution when nobody qualifies', () => {
    const { message, details } = example(
      [participant('a', 0), participant('b', 0)],
      200,
    );
    expect(details.get('a')!.group.thresholdPool).toBe(0);
    expect(message).toContain('Ningún socio alcanzó el 65 %');
    expect(message).toContain('Tu interés final: $100,00 = $100,00');
    expect(message).not.toContain('Reparto adicional');
    expect(message).not.toContain('Tu asignación:');
  });

  it('explains proportional fallback when proposed bonuses would reduce qualifying shares', () => {
    const { message } = example(
      [participant('a', 100), { ...participant('b', 0), feeContributions: 1 }],
      100,
    );
    expect(message).toContain(
      'El fondo no alcanzaba para cubrir las bonificaciones',
    );
    expect(message).not.toContain('Tu adicional por cumplir');
    expect(message).toContain('Tu interés final: $99,01 = $99,01');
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
    expect(message).toContain('Por agasajo: aportaste $100,00 de $100,00');
    expect(message).toContain('Interés base por tus aportes: $60,00');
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
