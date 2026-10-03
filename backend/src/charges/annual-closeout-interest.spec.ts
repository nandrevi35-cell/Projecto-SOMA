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
    expect(message).toContain(
      'Interés inicial por tus aportes: $100,00 (cuotas $100,00)',
    );
    expect(message).toContain(
      'Regla del 65 %: tus préstamos generaron $65,00; tu mínimo era $65,00 (65 % de $100,00)',
    );
    expect(message).toContain(
      '+$70,00 por redistribución del interés no asignado a quienes no alcanzaron el mínimo',
    );
    expect(message).toContain('Interés final a tu favor: $170,00');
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
      'Regla del 65 %: tus préstamos generaron $20,00; tu mínimo era $65,00 (65 % de $100,00)',
    );
    expect(message).toContain(
      'Base por tus préstamos: $20,00\n• +$10,00 de bonificación',
    );
    expect(message).toContain('Interés final a tu favor: $30,00');
    expect(message).not.toContain('por redistribución del interés no asignado');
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
    expect(message).toContain('Interés final a tu favor: $202,51');
    expect(message).toContain('+$35,00 por redistribución');
    expect(message).toContain('+$67,50 del interés retenido a suspendidos');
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
    expect(suspended).toContain('−$67,50 por retención de suspensión');
    expect(suspended).toContain('+$35,00 por redistribución');
    expect(suspended).toContain('Interés final a tu favor: $67,50');
  });

  it('does not claim redistribution when nobody qualifies', () => {
    const { message, details } = example(
      [participant('a', 0), participant('b', 0)],
      200,
    );
    expect(details.get('a')!.group.thresholdPool).toBe(0);
    expect(message).toContain('Ningún socio alcanzó el mínimo del 65 %');
    expect(message).toContain('Interés final a tu favor: $100,00');
    expect(message).not.toContain('por redistribución del interés no asignado');
  });

  it('explains proportional fallback when proposed bonuses would reduce qualifying shares', () => {
    const { message } = example(
      [participant('a', 100), { ...participant('b', 0), feeContributions: 1 }],
      100,
    );
    expect(message).toContain(
      'El fondo no alcanzaba para pagar las bonificaciones',
    );
    expect(message).not.toContain('por redistribución del interés no asignado');
    expect(message).toContain('Interés final a tu favor: $99,01');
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
      'Interés inicial por tus aportes: $60,00 (cuotas $30,00 + agasajo $30,00)',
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

describe('readable suspended member summary', () => {
  it('keeps the refund separate from debt and explains the adjustments briefly', () => {
    const { details } = example(
      [participant('a', 100), participant('b', 20)],
      200,
    );
    const member = {
      userId: 'milton',
      fullName: 'Cedeño Pazmiño - Milton Jaime',
      status: 'suspended',
      feeRefund: 0,
      agasajoRefund: 0,
      interestRefund: 19.58,
      interestBeforeSuspension: 39.16,
      suspensionWithheld: 19.58,
      outstandingDebt: 676.38,
      loanCount: 2,
      loanCapitalDisbursed: 1000,
      finesRegistered: 46.38,
      finesPaid: 46.38,
      interestBreakdown: {
        ...details.get('a')!,
        feeInterest: 21.38,
        agasajoInterest: 3.57,
        attributedInterest: 24.95,
        ownInterest: 114.99,
        personalThreshold: 16.22,
        thresholdExtra: 14.21,
      },
    };
    const message = buildAnnualCloseoutMessage({
      groupName: 'Grupo de ahorro y crédito 2026',
      year: 2026,
      member,
      groupMembers: [member],
      amount: 19.58,
      feeAmount: 0,
      interestAmount: 19.58,
      agasajoAmount: 0,
      paidTotal: 19.58,
      paidAt: new Date('2026-10-03T18:00:00Z'),
      reference: 'EJEMPLO',
      isDraft: true,
    });
    expect(message).toContain('*Tu devolución total: $19,58*');
    expect(message).toContain('Cuotas de ahorro a devolver: $0,00');
    expect(message).toContain('*Deuda pendiente con el grupo: $676,38*');
    expect(message).toContain('no se descuenta automáticamente');
    expect(message).toContain('mínimo era $16,22 (65 % de $24,95)');
    expect(message).toContain('+$14,21 por redistribución');
    expect(message).toContain('−$19,58 por retención de suspensión');
    expect(message).toContain('*Interés final a tu favor: $19,58*');
    expect(message.indexOf('Tu devolución total')).toBeLessThan(
      message.indexOf('Deuda pendiente'),
    );
    expect(message.indexOf('Deuda pendiente')).toBeLessThan(
      message.indexOf('Cómo se obtuvo'),
    );
    expect(message.indexOf('Cómo se obtuvo')).toBeLessThan(
      message.indexOf('Resumen del grupo'),
    );
    expect(message.split(/\s+/).length).toBeLessThan(230);
    expect(message).not.toMatch(/Transferencia realizada|\$656,80/);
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
    expect(message).toContain('Regla del 80 %');
    expect(message).toContain('5 % del promedio del fondo');
    expect(message).toContain('25 % del interés antes de la retención');
    expect(message).not.toContain('65 %');
    expect(message).not.toContain('50 %');
  });
});
