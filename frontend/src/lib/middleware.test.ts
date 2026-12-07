import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '../../middleware';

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

    it('un socio no llega a /api/admin (403)', () => {
        expect(middleware(request('/api/admin/groups/x', { role: 'user' })).status).toBe(403);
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
