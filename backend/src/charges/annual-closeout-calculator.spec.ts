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
