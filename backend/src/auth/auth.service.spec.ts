import { AuthService } from './auth.service';
import * as bcrypt from 'bcrypt';

jest.mock('bcrypt', () => ({ compare: jest.fn() }));

describe('login session replacement', () => {
  const sessions = { issue: jest.fn().mockResolvedValue('new-token') };
  const db = {
    query: jest.fn().mockResolvedValue({
      rows: [
        {
          id: 'member',
          password: 'hash',
          is_active: true,
          whatsapp_verified: true,
        },
      ],
    }),
  };
  const service = new AuthService(
    db as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    sessions as never,
  );
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not replace a session for an incorrect password', async () => {
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    await expect(
      service.login({ identifier: '123', password: 'wrong' }),
    ).rejects.toThrow();
    expect(sessions.issue).not.toHaveBeenCalled();
  });

  it('replaces the session only after validating the credentials', async () => {
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    expect(
      await service.login({ identifier: '123', password: 'correct' }),
    ).toMatchObject({ success: true, token: 'new-token' });
    expect(sessions.issue).toHaveBeenCalledWith('member', 'user');
  });
});
