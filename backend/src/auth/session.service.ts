import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../database.service';
import { AuthUser } from '../common/decorators/current-user.decorator';

@Injectable()
export class SessionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
  ) {}

  async issue(subject: string, role: AuthUser['role']): Promise<string> {
    const sid = randomUUID();
    // Firmar antes del cambio: un fallo de firma conserva la sesión anterior.
    const token = await this.jwt.signAsync({ sub: subject, role, sid });
    const payload = this.jwt.decode<{ exp: number }>(token);
    await this.db.query(
      `INSERT INTO auth_active_sessions(subject, session_id, expires_at)
       VALUES ($1, $2, to_timestamp($3))
       ON CONFLICT (subject) DO UPDATE
       SET session_id = EXCLUDED.session_id, expires_at = EXCLUDED.expires_at, updated_at = NOW()`,
      [subject, sid, payload.exp],
    );
    return token;
  }

  async assertActive(user: AuthUser): Promise<void> {
    const result = await this.db.query(
      'SELECT session_id, expires_at > NOW() AS active FROM auth_active_sessions WHERE subject = $1',
      [user.sub],
    );
    const row = result.rows[0] as
      { session_id: string; active: boolean } | undefined;
    // Compatibilidad del despliegue: un token antiguo solo sigue válido hasta
    // el primer ingreso nuevo de esa cuenta. Nunca desplaza una sesión nueva.
    if (!user.sid && !row) return;
    if (!row || row.session_id !== user.sid) {
      throw new UnauthorizedException({
        code: 'SESSION_REPLACED',
        message: 'Se inició sesión en otro dispositivo.',
      });
    }
    if (!row.active) {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Tu sesión se cerró.',
      });
    }
  }

  async revoke(user: AuthUser): Promise<void> {
    await this.db.query(
      'UPDATE auth_active_sessions SET expires_at = NOW(), updated_at = NOW() WHERE subject = $1 AND session_id = $2',
      [user.sub, user.sid || null],
    );
  }
}
