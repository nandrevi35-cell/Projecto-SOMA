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
    expect(message).toContain('Por lo que ahorraste te tocaban $100.00.');
    expect(message).toContain(
      'tus propios préstamos debían generar al menos $65.00 de interés (el 65 % de $100.00). Generaron $65.00, así que cumpliste',
    );
    expect(message).toContain(
      '+$70.00 extra: lo que no recibieron los socios que no llegaron a ese mínimo se repartió entre quienes sí llegaron.',
    );
    expect(message).toContain('Total de interés para ti: $170.00');
    expect(message).not.toContain('$30.00');
    expect(message).not.toContain('$999.00');
    expect(message).not.toMatch(/suspensión|multas|transferencia/i);
  });

  it('explains why a nonqualifier receives own interest plus the group bonus', () => {
    const { message } = example(
      [participant('a', 65), participant('b', 20)],
      200,
      'b',
    );
    expect(message).toContain(
      'debían generar al menos $65.00 de interés (el 65 % de $100.00). Generaron $20.00, menos de lo necesario.',
    );
    expect(message).toContain(
      'recibes el interés que generaron tus préstamos ($20.00) más una bonificación de $10.00 (el 10 % de lo que en promedio le toca a cada socio).',
    );
    expect(message).toContain('Total de interés para ti: $30.00');
    expect(message).not.toContain('extra: lo que no recibieron');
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
    expect(message).toContain('Total de interés para ti: $202.51');
    expect(message).toContain('+$35.00 extra: lo que no recibieron');
    expect(message).toContain('+$67.50 extra: parte del interés retenido a socios suspendidos');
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
    expect(suspended).toContain('−$67.50: como tu cuenta está suspendida, se retiene el 50 % de tu interés.');
    expect(suspended).toContain('+$35.00 extra: lo que no recibieron');
    expect(suspended).toContain('Total de interés para ti: $67.50');
  });

  it('does not claim redistribution when nobody qualifies', () => {
    const { message, details } = example(
      [participant('a', 0), participant('b', 0)],
      200,
    );
    expect(details.get('a')!.group.thresholdPool).toBe(0);
    expect(message).toContain('Este año ningún socio llegó al mínimo del 65 %');
    expect(message).toContain('Total de interés para ti: $100.00');
    expect(message).not.toContain('extra: lo que no recibieron');
  });

  it('explains proportional fallback when proposed bonuses would reduce qualifying shares', () => {
    const { message } = example(
      [participant('a', 100), { ...participant('b', 0), feeContributions: 1 }],
      100,
    );
    expect(message).toContain(
      'el fondo no alcanzaba para las bonificaciones',
    );
    expect(message).not.toContain('extra: lo que no recibieron');
    expect(message).toContain('Total de interés para ti: $99.01');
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
    expect(message).toContain('Por lo que ahorraste te tocaban $60.00.');
  });

  it('does not invent a 65% failure for a member without attributed interest', () => {
    const { message } = example(
      [{ ...participant('a', 30), feeContributions: 0 }],
      30,
    );
    expect(message).not.toContain('De dónde salen');
    expect(message).not.toContain('menos de lo necesario');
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
    expect(message).toContain('*Te corresponden $19.58 en total:*');
    expect(message).toContain('Tus cuotas mensuales ahorradas: $0.00');
    expect(message).toContain('*Además, debes al grupo $676.38.*');
    expect(message).toContain('no se descontó de lo que te corresponde');
    expect(message).toContain('al menos $16.22 de interés (el 65 % de $24.95)');
    expect(message).toContain('+$14.21 extra');
    expect(message).toContain('−$19.58: como tu cuenta está suspendida');
    expect(message).toContain('*Total de interés para ti: $19.58*');
    expect(message.indexOf('Te corresponden')).toBeLessThan(
      message.indexOf('debes al grupo'),
    );
    expect(message.indexOf('debes al grupo')).toBeLessThan(
      message.indexOf('De dónde salen'),
    );
    expect(message.indexOf('De dónde salen')).toBeLessThan(
      message.indexOf('El grupo este año'),
    );
    expect(message.split(/\s+/).length).toBeLessThan(230);
    expect(message).not.toMatch(/Te transferimos|\$656\.80/);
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
    expect(message).toContain('(el 80 % de');
    expect(message).toContain('el 5 % de lo que en promedio le toca a cada socio');
    expect(message).toContain('se retiene el 25 % de tu interés');
    expect(message).not.toContain('65 %');
    expect(message).not.toContain('50 %');
  });
});
