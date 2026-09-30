import { JwtAuthGuard } from './jwt-auth.guard';

describe('JWT session enforcement', () => {
  const request = { headers: { authorization: 'Bearer token' } };
  const context = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => request }),
  };
  const jwt = {
    verifyAsync: jest
      .fn()
      .mockResolvedValue({ sub: 'member', role: 'user', sid: 'old' }),
  };
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
  const sessions = { assertActive: jest.fn() };
  const guard = new JwtAuthGuard(
    jwt as never,
    reflector as never,
    sessions as never,
  );
  beforeEach(() => {
    jest.clearAllMocks();
  });
  it('checks session activity after cryptographic verification', async () => {
    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(sessions.assertActive).toHaveBeenCalledWith({
      sub: 'member',
      role: 'user',
      sid: 'old',
    });
  });
  it('blocks a replaced session even with a valid signature', async () => {
    sessions.assertActive.mockRejectedValueOnce(new Error('replaced'));
    await expect(guard.canActivate(context as never)).rejects.toThrow(
      'replaced',
    );
  });
});
