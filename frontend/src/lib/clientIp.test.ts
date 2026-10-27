import { describe, expect, it } from 'vitest';
import { clientIpFromHeaders } from './clientIp';

const h = (values: Record<string, string>) => new Headers(values);

describe('clientIpFromHeaders', () => {
    it('toma la última IP de X-Forwarded-For (la que añadió el proxy, no la que envió el cliente)', () => {
        expect(clientIpFromHeaders(h({ 'x-forwarded-for': '1.1.1.1, 203.0.113.7' }))).toBe('203.0.113.7');
    });

    it('usa CF-Connecting-IP o X-Real-IP si no hay X-Forwarded-For', () => {
        expect(clientIpFromHeaders(h({ 'cf-connecting-ip': '2001:db8::1' }))).toBe('2001:db8::1');
        expect(clientIpFromHeaders(h({ 'x-real-ip': '198.51.100.4' }))).toBe('198.51.100.4');
    });

    it('descarta valores que no son una IP', () => {
        // Headers() rechaza saltos de línea; un objeto plano simula un valor ya leído.
        expect(clientIpFromHeaders({ get: () => 'evil\r\nheader' })).toBeUndefined();
        expect(clientIpFromHeaders(h({ 'x-forwarded-for': 'not-an-ip' }))).toBeUndefined();
        expect(clientIpFromHeaders(h({}))).toBeUndefined();
    });
});
