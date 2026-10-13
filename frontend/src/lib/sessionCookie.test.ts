import { describe, it, expect, afterEach } from 'vitest';
import { sessionCookieSecure, sessionCookieOptions } from './sessionCookie';

const originalNodeEnv = process.env.NODE_ENV;
const originalFlag = process.env.SESSION_COOKIE_SECURE;

function setEnv(nodeEnv: string | undefined, flag: string | undefined) {
  // NODE_ENV es readonly en los tipos de Node, pero en runtime es un string normal.
  (process.env as Record<string, string | undefined>).NODE_ENV = nodeEnv;
  if (flag === undefined) delete process.env.SESSION_COOKIE_SECURE;
  else process.env.SESSION_COOKIE_SECURE = flag;
}

afterEach(() => setEnv(originalNodeEnv, originalFlag));

describe('sessionCookieSecure', () => {
  it('sin la var, conserva el comportamiento previo (Secure solo en producción)', () => {
    setEnv('production', undefined);
    expect(sessionCookieSecure()).toBe(true);
    setEnv('development', undefined);
    expect(sessionCookieSecure()).toBe(false);
  });

  it('en false desactiva Secure incluso en producción (despliegue LAN por HTTP)', () => {
    // El caso que importa: sin esto el navegador descarta la cookie y el login
    // rebota en bucle sin mostrar ningún error.
    for (const flag of ['false', '0', 'FALSE', ' false ']) {
      setEnv('production', flag);
      expect(sessionCookieSecure()).toBe(false);
    }
  });

  it('en true fuerza Secure incluso fuera de producción', () => {
    for (const flag of ['true', '1', 'TRUE']) {
      setEnv('development', flag);
      expect(sessionCookieSecure()).toBe(true);
    }
  });

  it('un valor sin sentido cae al default en vez de desactivar Secure', () => {
    setEnv('production', 'quizas');
    expect(sessionCookieSecure()).toBe(true);
  });
});

describe('sessionCookieOptions', () => {
  it('mantiene httpOnly, sameSite lax y path raíz en todos los casos', () => {
    setEnv('production', 'false');
    expect(sessionCookieOptions()).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
  });

  it('no fija maxAge: cada emisor define su propia expiración', () => {
    setEnv('production', undefined);
    expect(sessionCookieOptions()).not.toHaveProperty('maxAge');
  });
});
