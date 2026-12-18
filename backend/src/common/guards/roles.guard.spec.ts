import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { Roles } from '../decorators/roles.decorator';
import { GroupAdmin, entityBody, entityParam, groupBody, groupParam } from '../group-admin/group-admin.decorator';

const G1 = '11111111-1111-4111-8111-111111111111';
const G2 = '22222222-2222-4222-8222-222222222222';
const ADMIN_OF_G1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PLAIN_MEMBER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CHARGE_G1 = 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1';
const CHARGE_G1B = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3';
const CHARGE_G2 = 'c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2';
const ACTION_G2 = 'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2';

/** Una base mínima: dos grupos, cargos en ambos y un admin solo del primero. */
function answer(sql: string, params: unknown[]) {
        if (sql.includes('FROM savings_groups WHERE id')) return { rows: [G1, G2].includes(params[0] as string) ? [{ id: params[0] }] : [] };
        if (sql.includes('FROM savings_groups WHERE slug')) return { rows: params[0] === 'grupo-uno' ? [{ id: G1 }] : [] };
        if (sql.includes('FROM charges')) {
            const groups: Record<string, string> = { [CHARGE_G1]: G1, [CHARGE_G1B]: G1, [CHARGE_G2]: G2 };
            return { rows: (params[0] as string[]).filter((id) => groups[id]).map((id) => ({ id, group_id: groups[id] })) };
        }
        if (sql.includes('FROM member_action_log')) {
            return { rows: (params[0] as string[]).includes(ACTION_G2) ? [{ id: ACTION_G2, group_id: G2 }] : [] };
        }
        if (sql.includes('FROM shadow_voucher_decisions')) return { rows: [] };
        if (sql.includes('FROM group_members gm')) return { rows: params[0] === G1 && params[1] === ADMIN_OF_G1 ? [{ '?column?': 1 }] : [] };
        throw new Error(`consulta inesperada: ${sql}`);
}
const db = { query: jest.fn((sql: string, params: unknown[] = []) => Promise.resolve().then(() => answer(sql, params))) };

class Routes {
    @Roles('admin') adminOnly() { }
    @Roles('admin') @GroupAdmin('read', groupParam('groupId')) groupRead() { }
    @Roles('admin') @GroupAdmin('write', entityBody('charge', 'charges', { many: true, field: 'id' }), groupBody('groupId', true), entityBody('intake', 'intakeId', { optional: true })) batchPay() { }
    @Roles('admin') @GroupAdmin('write', groupParam('groupId'), entityParam('memberAction', 'actionId')) undo() { }
}

const guard = new RolesGuard(new Reflector(), db as never);
function run(handler: keyof Routes, user: object | undefined, req: Record<string, unknown> = {}) {
    const request = { user, ...req } as Record<string, unknown>;
    const context = {
        getHandler: () => Reflect.get(Routes.prototype, handler) as object,
        getClass: () => Routes,
        switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { result: guard.canActivate(context), request };
}

describe('RolesGuard con administradores de grupo', () => {
    const admin = { sub: ADMIN_OF_G1, role: 'user' };

    it('el administrador principal pasa sin consultar la base', async () => {
        db.query.mockClear();
        await expect(run('adminOnly', { sub: 'admin', role: 'admin' }).result).resolves.toBe(true);
        expect(db.query).not.toHaveBeenCalled();
    });

    it('una ruta de admin sin @GroupAdmin sigue cerrada para cualquier socio', async () => {
        await expect(run('adminOnly', admin).result).rejects.toThrow(ForbiddenException);
    });

    it('abre la ruta del grupo que administra (por id o por slug) y deja el grupo en la petición', async () => {
        const byId = run('groupRead', admin, { params: { groupId: G1 } });
        await expect(byId.result).resolves.toBe(true);
        expect(byId.request.groupAdmin).toEqual({ groupId: G1, access: 'read' });
        await expect(run('groupRead', admin, { params: { groupId: 'grupo-uno' } }).result).resolves.toBe(true);
    });

    it('cierra otros grupos, grupos inexistentes y a socios que no son admin', async () => {
        await expect(run('groupRead', admin, { params: { groupId: G2 } }).result).rejects.toThrow(ForbiddenException);
        await expect(run('groupRead', admin, { params: { groupId: 'no-existe' } }).result).rejects.toThrow(ForbiddenException);
        await expect(run('groupRead', { sub: PLAIN_MEMBER, role: 'user' }, { params: { groupId: G1 } }).result).rejects.toThrow(ForbiddenException);
        await expect(run('groupRead', undefined, { params: { groupId: G1 } }).result).rejects.toThrow(ForbiddenException);
    });

    it('un pago en lote solo pasa si TODOS los cargos son de su grupo', async () => {
        await expect(run('batchPay', admin, { body: { charges: [{ id: CHARGE_G1 }, { id: CHARGE_G1B }] } }).result).resolves.toBe(true);
        await expect(run('batchPay', admin, { body: { charges: [{ id: CHARGE_G1 }, { id: CHARGE_G2 }] } }).result).rejects.toThrow(ForbiddenException);
        await expect(run('batchPay', admin, { body: { charges: [{ id: CHARGE_G1 }], groupId: G2 } }).result).rejects.toThrow(ForbiddenException);
        await expect(run('batchPay', admin, { body: { charges: [{ id: 'no-es-uuid' }] } }).result).rejects.toThrow(ForbiddenException);
        await expect(run('batchPay', admin, { body: { charges: [] } }).result).rejects.toThrow(ForbiddenException);
    });

    it('un comprobante de WhatsApp sin grupo conocido no se puede resolver', async () => {
        const intakeId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
        await expect(run('batchPay', admin, { body: { charges: [{ id: CHARGE_G1 }], intakeId } }).result).rejects.toThrow(ForbiddenException);
    });

    it('no deshace una acción de otro grupo aunque la URL diga el suyo', async () => {
        await expect(run('undo', admin, { params: { groupId: G1, actionId: ACTION_G2 } }).result).rejects.toThrow(ForbiddenException);
    });
});
