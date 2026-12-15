import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from './decorators/current-user.decorator';

interface Queryable {
    query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ¿Puede quien pide leer los datos de `targetUserId`? El admin, la propia persona o el dueño
 * de una cuenta adicional (docs/cuenta-adicional.md): la cuenta adicional no inicia sesión,
 * su dueño la ve desde su propio panel.
 */
export async function canReadMemberAccount(db: Queryable, currentUser: AuthUser, targetUserId: string): Promise<boolean> {
    if (currentUser.role === 'admin' || currentUser.sub === targetUserId) return true;
    if (!UUID.test(targetUserId) || !UUID.test(String(currentUser.sub))) return false;
    const res = await db.query('SELECT 1 FROM users WHERE id = $1 AND account_owner_id = $2', [targetUserId, currentUser.sub]);
    return res.rows.length > 0;
}

export async function assertCanReadMemberAccount(db: Queryable, currentUser: AuthUser, targetUserId: string): Promise<void> {
    if (!await canReadMemberAccount(db, currentUser, targetUserId)) {
        throw new ForbiddenException('No puedes acceder a los datos de otro usuario');
    }
}

/**
 * Para los «mine» del socio: la persona de la sesión, o su cuenta adicional si la pide con
 * `?cuenta=<id>`. Nunca otra.
 */
export async function memberAccountId(db: Queryable, currentUser: AuthUser, account?: string | null): Promise<string> {
    if (!account || account === currentUser.sub) return currentUser.sub;
    await assertCanReadMemberAccount(db, currentUser, account);
    return account;
}
