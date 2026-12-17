import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '../../middleware';
import { assertSafeBackendPath, canRetry } from './backendFetch';
import { loginResponseForBrowser, storedUserFrom } from './loginResponse';
import { AUTH_BODY_LIMIT, BodyTooLargeError, InvalidJsonError, bodyErrorResponse, bodyLimitFor, readJsonLimited } from './requestBody';

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
    new Request('https://bancasoma.online/api/auth/login', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);

describe('cuerpos limitados', () => {
    it('lee un JSON normal', async () => {
        await expect(readJsonLimited(post(JSON.stringify({ a: 1 })))).resolves.toEqual({ a: 1 });
    });

    it('corta por content-length declarado sin leer el cuerpo', async () => {
        await expect(readJsonLimited(post('{}', { 'content-length': String(AUTH_BODY_LIMIT + 1) }))).rejects.toBeInstanceOf(BodyTooLargeError);
    });

    it('corta aunque el cuerpo llegue sin content-length (por partes)', async () => {
        const big = 'x'.repeat(AUTH_BODY_LIMIT + 10);
        const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`{"a":"${big}"}`)); c.close(); } });
        await expect(readJsonLimited(post(stream))).rejects.toBeInstanceOf(BodyTooLargeError);
    });

    it('JSON inválido es un 400, demasiado grande un 413', async () => {
        await expect(readJsonLimited(post('{no'))).rejects.toBeInstanceOf(InvalidJsonError);
        expect(bodyErrorResponse(new BodyTooLargeError())?.status).toBe(413);
        expect(bodyErrorResponse(new InvalidJsonError())?.status).toBe(400);
        expect(bodyErrorResponse(new Error('otro'))).toBeNull();
    });

    it('límite por ruta', () => {
        expect(bodyLimitFor('/api/auth/register')).toBe(AUTH_BODY_LIMIT);
        expect(bodyLimitFor('/api/mobile/auth/login')).toBe(AUTH_BODY_LIMIT);
        expect(bodyLimitFor('/api/admin/groups/x/welcome/document')).toBe(12 * 1024 * 1024);
        expect(bodyLimitFor('/api/user/loan-requests/x/cancel')).toBe(1024 * 1024);
    });

    it('el middleware responde 413 antes de llegar a la ruta', () => {
        const req = new NextRequest(new URL('/api/auth/register', 'https://bancasoma.online'), {
            method: 'POST', headers: { 'content-length': String(50 * 1024 * 1024) },
        });
        expect(middleware(req).status).toBe(413);
        const ok = new NextRequest(new URL('/api/auth/register', 'https://bancasoma.online'), {
            method: 'POST', headers: { 'content-length': '300' },
        });
        expect(ok && middleware(ok).headers.get('x-middleware-next')).toBe('1');
    });
});

describe('reintentos de backendFetch', () => {
    const refused = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    const reset = Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } });

    it('las lecturas se reintentan siempre', () => {
        expect(canRetry(undefined, reset)).toBe(true);
        expect(canRetry('GET', reset)).toBe(true);
    });

    it('una escritura solo si nunca se envió', () => {
        expect(canRetry('POST', refused)).toBe(true);
        expect(canRetry('POST', reset)).toBe(false);
        expect(canRetry('delete', new Error('x'))).toBe(false);
    });
});

describe('rutas del backend', () => {
    it('acepta rutas normales con query', () => {
        expect(() => assertSafeBackendPath('/charges/user/abc/group/def?x=../..')).not.toThrow();
        expect(() => assertSafeBackendPath('/personal-management/interest/holidays/2026-12-25')).not.toThrow();
    });

    it('rechaza segmentos que salen de la ruta', () => {
        for (const path of ['/charges/user/../../auth/admin/users', '/a/./b', '/charges/%2e%2e/x', '/a/b%2Fc', '/a\\b', 'charges']) {
            expect(() => assertSafeBackendPath(path), path).toThrow();
        }
    });
});

describe('lo que el navegador recibe del login', () => {
    it('sin token y con el usuario recortado a id y nombre', () => {
        const out = loginResponseForBrowser({
            success: true, role: 'user', token: 'jwt',
            user: { id: 'u1', first_name: 'Ana', cedula: '1712345678', telefono: '099', email: 'a@b.ec' },
        });
        expect(out).toEqual({ success: true, role: 'user', user: { id: 'u1', first_name: 'Ana', nickname: null, avatar: null } });
        // El apodo y el avatar del perfil sí llegan: son el saludo y la barra (docs/perfil.md).
        expect(loginResponseForBrowser({ success: true, role: 'user', token: 'jwt', user: { id: 'u1', first_name: 'Ana', nickname: 'Anita', avatar: 'buho', cedula: '1' } }))
            .toEqual({ success: true, role: 'user', user: { id: 'u1', first_name: 'Ana', nickname: 'Anita', avatar: 'buho' } });
    });

    it('el admin (sin usuario) y los errores pasan sin token', () => {
        expect(loginResponseForBrowser({ success: true, role: 'admin', token: 'jwt' })).toEqual({ success: true, role: 'admin' });
        expect(loginResponseForBrowser({ message: 'x', code: 'ACTIVATION_REQUIRED' })).toEqual({ message: 'x', code: 'ACTIVATION_REQUIRED' });
    });

    it('storedUserFrom descarta valores sin id', () => {
        expect(storedUserFrom(null)).toBeNull();
        expect(storedUserFrom({ first_name: 'Ana' })).toBeNull();
        expect(storedUserFrom({ id: 'u1' })).toEqual({ id: 'u1', first_name: '', nickname: null, avatar: null });
    });
});

describe('tope por comprobante', () => {
    it('monto máximo por comprobante: vacío o entre $1 y $100 000 con centavos', async () => {
        const { validMaxAmount } = await import('@/components/admin/groups/[slug]/ReceiptAutomationSettings');
        expect(validMaxAmount(null)).toBe(true);
        expect(validMaxAmount(150)).toBe(true);
        expect(validMaxAmount(10.1)).toBe(true);
        expect(validMaxAmount(0.5)).toBe(false);
        expect(validMaxAmount(10.123)).toBe(false);
        expect(validMaxAmount(Number.NaN)).toBe(false);
        expect(validMaxAmount(200000)).toBe(false);
    });
});
