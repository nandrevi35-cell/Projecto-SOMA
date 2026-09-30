import { PGlite } from '@electric-sql/pglite';
import { JwtService } from '@nestjs/jwt';
import { MigrationBuilder } from 'node-pg-migrate';
import { up } from '../../migrations/1787900000000_single-active-session';
import { SessionService } from './session.service';
import { AuthUser } from '../common/decorators/current-user.decorator';

const jwt = new JwtService({
  secret: 'isolated-session-test-secret',
  signOptions: { expiresIn: '12h' },
});
describe('single active session (PostgreSQL)', () => {
  let db: PGlite;
  let service: SessionService;
  beforeAll(async () => {
    db = new PGlite();
    let sql = '';
    await up({
      sql: (value: string) => {
        sql += value;
      },
    } as MigrationBuilder);
    await db.exec(sql);
    service = new SessionService(db as never, jwt);
  }, 30000);
  afterAll(async () => {
    await db.close();
  });

  it.each(['member', 'admin'])(
    'a second login invalidates the first token for %s',
    async (subject) => {
      const first = jwt.verify<AuthUser>(
        await service.issue(subject, subject === 'admin' ? 'admin' : 'user'),
      );
      await expect(service.assertActive(first)).resolves.toBeUndefined();
      const second = jwt.verify<AuthUser>(
        await service.issue(subject, subject === 'admin' ? 'admin' : 'user'),
      );
      await expect(service.assertActive(first)).rejects.toMatchObject({
        response: { code: 'SESSION_REPLACED' },
      });
      await expect(service.assertActive(second)).resolves.toBeUndefined();
      // Cerrar la sesión antigua no puede revocar el ingreso nuevo.
      await service.revoke(first);
      await expect(service.assertActive(second)).resolves.toBeUndefined();
    },
  );

  it('keeps exactly one active token after concurrent logins', async () => {
    const tokens = await Promise.all([
      service.issue('concurrent', 'user'),
      service.issue('concurrent', 'user'),
    ]);
    const results = await Promise.allSettled(
      tokens.map((token) => service.assertActive(jwt.verify<AuthUser>(token))),
    );
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      (
        await db.query(
          'SELECT * FROM auth_active_sessions WHERE subject = $1',
          ['concurrent'],
        )
      ).rows,
    ).toHaveLength(1);
  });

  it('revokes the token on logout without deleting the session record', async () => {
    const user = jwt.verify<AuthUser>(await service.issue('logout', 'user'));
    await service.revoke(user);
    await expect(service.assertActive(user)).rejects.toMatchObject({
      response: { code: 'SESSION_EXPIRED' },
    });
    expect(
      (
        await db.query(
          'SELECT * FROM auth_active_sessions WHERE subject = $1',
          ['logout'],
        )
      ).rows,
    ).toHaveLength(1);
  });

  it('preserves a legacy token only until the first new login', async () => {
    const legacy: AuthUser = { sub: 'legacy', role: 'user' };
    await expect(service.assertActive(legacy)).resolves.toBeUndefined();
    await service.issue('legacy', 'user');
    await expect(service.assertActive(legacy)).rejects.toMatchObject({
      response: { code: 'SESSION_REPLACED' },
    });
  });

  it('rejects a signed session id that was never registered', async () => {
    await expect(
      service.assertActive({
        sub: 'unknown',
        role: 'user',
        sid: 'unregistered',
      }),
    ).rejects.toThrow();
  });
});
