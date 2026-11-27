import {
  closeoutBalance,
  splitCloseoutPayment,
} from './annual-closeout-calculator';

const member = {
  userId: 'member-1',
  fullName: 'Socio',
  status: 'active',
  feeRefund: 180,
  interestRefund: 35.65,
  agasajoRefund: 20,
};

describe('annual closeout amounts', () => {
  it('keeps fee, interest, agasajo and earlier deliveries separate', () => {
    expect(closeoutBalance(member, 100)).toMatchObject({
      entitlement: 235.65,
      paid: 100,
      remaining: 135.65,
      paymentStatus: 'partial',
    });
  });

  it('assigns a partial delivery in cents without exceeding a component', () => {
    expect(
      splitCloseoutPayment(
        member,
        { fee: 175, interest: 0, agasajo: 0 },
        40.65,
      ),
    ).toEqual({
      fee: 5,
      interest: 35.65,
      agasajo: 0,
      extra: 0,
      reward: 0,
      recovery: 0,
    });
  });

  it('2027+: after fee, interest and agasajo come extra savings, the prize and late recovery', () => {
    const capital = { ...member, agasajoRefund: 0, extraRefund: 100, rewardAmount: 66.67, recoveryAmount: 1.13 };
    expect(closeoutBalance(capital, 0).entitlement).toBe(180 + 35.65 + 100 + 66.67 + 1.13);
    expect(splitCloseoutPayment(capital, { fee: 180, interest: 35.65, agasajo: 0, extra: 50 }, 117.8)).toEqual({
      fee: 0, interest: 0, agasajo: 0, extra: 50, reward: 66.67, recovery: 1.13,
    });
  });

  it('rejects an overpayment', () => {
    expect(() =>
      splitCloseoutPayment(
        member,
        { fee: 180, interest: 35.65, agasajo: 0 },
        20.01,
      ),
    ).toThrow('supera el saldo');
  });

  it('a member without refundable agasajo cannot be assigned that component', () => {
    const noAgasajo = { ...member, agasajoRefund: 0 };
    expect(closeoutBalance(noAgasajo, 0).entitlement).toBe(215.65);
    expect(() =>
      splitCloseoutPayment(
        noAgasajo,
        { fee: 180, interest: 35.65, agasajo: 0 },
        0.01,
      ),
    ).toThrow('supera el saldo');
  });
});
