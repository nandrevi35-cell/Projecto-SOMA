import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '../../middleware';
import { groupAdminApiAllowed, groupAdminPageSlug } from './groupAdminAccess';

const jwt = (exp: number) => `x.${btoa(JSON.stringify({ exp })).replace(/=+$/, '')}.y`;
const request = (path: string, session?: { role: string }) => {
    const req = new NextRequest(new URL(path, 'https://bancasoma.online'));
    if (session) req.cookies.set('soma_session', JSON.stringify({ ...session, token: jwt(Date.now() / 1000 + 3600) }));
    return req;
};

describe('middleware: proxies del panel', () => {
    it('sin sesión, /api/admin responde 401', () => {
        expect(middleware(request('/api/admin/groups/x')).status).toBe(401);
    });

    it('un socio no llega a lo que nunca es de un grupo (403)', () => {
        for (const path of ['/api/admin/users', '/api/admin/groups', '/api/admin/personal', '/api/admin/receipt-review', '/api/admin/admin-channel', '/api/admin/groups/../users']) {
            expect(middleware(request(path, { role: 'user' })).status).toBe(403);
        }
    });

    it('un socio pasa a los proxies de un grupo: el backend decide si administra ESE grupo', () => {
        const res = middleware(request('/api/admin/groups/mi-grupo/fees', { role: 'user' }));
        expect(res.headers.get('x-middleware-next')).toBe('1');
    });

    it('el administrador pasa', () => {
        const res = middleware(request('/api/admin/groups/x', { role: 'admin' }));
        expect(res.headers.get('x-middleware-next')).toBe('1');
    });

    it('las rutas de socio no se tocan', () => {
        const res = middleware(request('/api/user/groups/x/member-view', { role: 'user' }));
        expect(res.headers.get('x-middleware-next')).toBe('1');
    });
});

describe('middleware: videos tutoriales', () => {
    it('reescribe el video y su portada directo al backend (conserva Content-Length y Range)', () => {
        const res = middleware(request('/api/tutoriales/prestamo.mp4'));
        expect(res.headers.get('x-middleware-rewrite')).toMatch(/\/tutorials\/prestamo\.mp4$/);
        expect(middleware(request('/api/tutoriales/prestamo.jpg')).headers.get('x-middleware-rewrite')).toMatch(/\/tutorials\/prestamo\.jpg$/);
    });

    it('no reescribe otros nombres', () => {
        expect(middleware(request('/api/tutoriales/prestamo.exe')).headers.get('x-middleware-rewrite')).toBeNull();
        expect(middleware(request('/api/tutoriales/..%2Fsecreto.mp4')).headers.get('x-middleware-rewrite')).toBeNull();
    });
});

describe('administrador de grupo (docs/admin-de-grupo.md)', () => {
    it('solo deja los proxies que pueden ser de un grupo', () => {
        expect(groupAdminApiAllowed('/api/admin/groups/la-floresta')).toBe(true);
        expect(groupAdminApiAllowed('/api/admin/charges/batch-pay')).toBe(true);
        expect(groupAdminApiAllowed('/api/admin/loan-requests/group/x')).toBe(true);
        expect(groupAdminApiAllowed('/api/admin/extra-activities')).toBe(true);
        expect(groupAdminApiAllowed('/api/admin/receipt-review/pending-for-group/x')).toBe(true);
        expect(groupAdminApiAllowed('/api/admin/receipt-review/00000000-0000-0000-0000-000000000000/dismiss')).toBe(true);
        expect(groupAdminApiAllowed('/api/admin/receipt-review/pending')).toBe(false);
        expect(groupAdminApiAllowed('/api/admin/groups')).toBe(false);
        expect(groupAdminApiAllowed('/api/admin/charges')).toBe(false);
        expect(groupAdminApiAllowed('/api/admin/users/1')).toBe(false);
        expect(groupAdminApiAllowed('/api/admin/groups/x/../../users')).toBe(false);
    });

    it('la única página del panel que abre es la de un grupo', () => {
        expect(groupAdminPageSlug('/admin/groups/la-floresta')).toBe('la-floresta');
        expect(groupAdminPageSlug('/admin/groups')).toBeNull();
        expect(groupAdminPageSlug('/admin/users')).toBeNull();
        expect(groupAdminPageSlug('/admin/groups/x/otra')).toBeNull();
    });

    it('el socio entra a la página de un grupo y a nada más del panel', () => {
        expect(middleware(request('/admin/groups/la-floresta', { role: 'user' })).headers.get('location')).toBeNull();
        expect(middleware(request('/admin/users', { role: 'user' })).headers.get('location')).toMatch(/\/dashboard$/);
        expect(middleware(request('/admin/groups', { role: 'user' })).headers.get('location')).toMatch(/\/dashboard$/);
    });
});
