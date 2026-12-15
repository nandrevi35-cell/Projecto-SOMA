import { ForbiddenException } from '@nestjs/common';
import { canReadMemberAccount, memberAccountId } from './member-account';

const OWNER = '11111111-1111-4111-8111-111111111111';
const EXTRA = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

function db(owned: boolean) {
    return { query: jest.fn().mockResolvedValue({ rows: owned ? [{}] : [] }) };
}

describe('acceso a una cuenta adicional', () => {
    it('el admin y la propia persona pasan sin consultar la base', async () => {
        const d = db(false);
        expect(await canReadMemberAccount(d, { sub: 'admin', role: 'admin' }, EXTRA)).toBe(true);
        expect(await canReadMemberAccount(d, { sub: OWNER, role: 'user' }, OWNER)).toBe(true);
        expect(d.query).not.toHaveBeenCalled();
    });

    it('otra persona solo si es el dueño de esa cuenta', async () => {
        expect(await canReadMemberAccount(db(true), { sub: OWNER, role: 'user' }, EXTRA)).toBe(true);
        expect(await canReadMemberAccount(db(false), { sub: OTHER, role: 'user' }, EXTRA)).toBe(false);
        expect(await canReadMemberAccount(db(true), { sub: OWNER, role: 'user' }, 'no-uuid')).toBe(false);
    });

    it('los «mine» usan la sesión, o la cuenta adicional pedida si es suya', async () => {
        expect(await memberAccountId(db(false), { sub: OWNER, role: 'user' }, undefined)).toBe(OWNER);
        expect(await memberAccountId(db(true), { sub: OWNER, role: 'user' }, EXTRA)).toBe(EXTRA);
        await expect(memberAccountId(db(false), { sub: OTHER, role: 'user' }, EXTRA)).rejects.toBeInstanceOf(ForbiddenException);
    });
});
