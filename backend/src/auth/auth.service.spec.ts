import { AuthService } from './auth.service';
import * as bcrypt from 'bcrypt';

jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  genSalt: jest.fn().mockResolvedValue('salt'),
  hash: jest.fn().mockResolvedValue('hash-secreto'),
}));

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

describe('registro público', () => {
  const make = (existing: Record<string, unknown> | null) => {
    const db = {
      query: jest.fn((sql: string) =>
        Promise.resolve({
          rows: sql.startsWith('SELECT')
            ? existing ? [existing] : []
            : [{ id: 'nuevo', password: 'hash-secreto', email: 'x@y.ec' }],
        }),
      ),
    };
    const service = new AuthService(
      db as never, {} as never, { now: () => new Date() } as never, {} as never, {} as never, {} as never,
    );
    return service;
  };

  it('no devuelve datos de una cuenta existente sin verificar', async () => {
    const service = make({ id: 'otro', whatsapp_verified: false, password: 'hash-ajeno', email: 'ajeno@y.ec', telefono: '0999999999' });
    const result = await service.register({ cedula: '0912345678', email: 'a@b.ec', password: 'abcdef' });
    expect(JSON.stringify(result)).not.toMatch(/hash|ajeno|0999999999/);
  });

  it('al crear una cuenta no devuelve el hash de la contraseña', async () => {
    const service = make(null);
    const result = await service.register({ cedula: '0912345678', email: 'a@b.ec', password: 'abcdef' });
    expect(result).toEqual({ success: true, userId: 'nuevo' });
  });
});

describe('contraseña provisional (la cédula) y cambio obligatorio', () => {
  const make = (row: Record<string, unknown>) => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [row] }) };
    const sessions = { issue: jest.fn().mockResolvedValue('token') };
    const service = new AuthService(
      db as never, {} as never, { now: () => new Date() } as never, {} as never, { enqueue: jest.fn() } as never, sessions as never,
    );
    return { db, service, sessions };
  };
  const pending = {
    id: 'member', cedula: '1234567890', telefono: '0991234535', first_name: 'Ana', second_name: 'Pérez',
    password: 'hash-de-la-cedula', password_set_at: null, is_active: true, whatsapp_verified: true,
  };
  beforeEach(() => jest.clearAllMocks());

  it('con la cédula correcta no entra todavía: pide crear su contraseña', async () => {
    const { service, sessions } = make(pending);
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    await expect(service.login({ identifier: '1234567890', password: '1234567890' }))
      .rejects.toMatchObject({ response: { code: 'ACTIVATION_REQUIRED' } });
    expect(sessions.issue).not.toHaveBeenCalled();
  });

  it('con una contraseña equivocada responde como cualquier fallo, sin revelar que está pendiente', async () => {
    const { service } = make(pending);
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    const error = await service.login({ identifier: '1234567890', password: 'otra' }).catch((e: unknown) => e);
    expect(JSON.stringify((error as { response?: unknown }).response)).not.toContain('ACTIVATION_REQUIRED');
  });

  it('sin la columna (migración sin aplicar) el login sigue igual que antes', async () => {
    const { service } = make({ ...pending, password_set_at: undefined, password: 'hash' });
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    await expect(service.login({ identifier: '1234567890', password: 'buena' })).resolves.toMatchObject({ success: true });
  });

  it('crear la contraseña con la actual la guarda, marca la cuenta y cierra las sesiones', async () => {
    const { db, service } = make(pending);
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    await expect(service.changePassword({ cedula: '1234567890', currentPassword: '1234567890', newPassword: 'clave-segura' }))
      .resolves.toMatchObject({ success: true });
    const sql = db.query.mock.calls.map(([q]) => String(q));
    expect(sql.some((q) => q.includes('UPDATE users SET password = $1'))).toBe(true);
    expect(sql.some((q) => q.includes('password_set_at = NOW()'))).toBe(true);
    expect(sql.some((q) => q.includes('DELETE FROM auth_active_sessions'))).toBe(true);
  });

  it('no cambia nada si la contraseña actual es incorrecta', async () => {
    const { db, service } = make(pending);
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    await expect(service.changePassword({ cedula: '1234567890', currentPassword: 'mala', newPassword: 'clave-segura' })).rejects.toThrow();
    expect(db.query.mock.calls.some(([q]) => String(q).includes('UPDATE users SET password = $1'))).toBe(false);
  });

  it('la nueva no puede contener la cédula', async () => {
    const { service } = make(pending);
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    await expect(service.changePassword({ cedula: '1234567890', currentPassword: '1234567890', newPassword: 'x1234567890' }))
      .rejects.toThrow('cédula');
  });

  it('restablecer: la contraseña vuelve a ser la cédula y cierra la sesión', async () => {
    const { db, service } = make({ id: 'member', cedula: '1234567890', is_soma: false, account_owner_id: null });
    await expect(service.resetPasswordToCedula('member')).resolves.toEqual({ success: true });
    expect(bcrypt.hash).toHaveBeenCalledWith('1234567890', 10);
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('password_set_at = NULL'), ['hash-secreto', 'member']);
    expect(db.query.mock.calls.some(([q]) => String(q).includes('DELETE FROM auth_active_sessions'))).toBe(true);
  });

  it('una cuenta adicional o SOMA no se restablece', async () => {
    const { service } = make({ id: 'x', cedula: 'C000000001', is_soma: false, account_owner_id: 'owner' });
    await expect(service.resetPasswordToCedula('x')).rejects.toThrow('acceso propio');
  });
});
