import { describe, expect, it } from 'vitest';
import { backendProfileAdminPath, backendProfilePath } from './profileProxy';

describe('rutas del perfil', () => {
    it('el socio solo llega a su perfil', () => {
        expect(backendProfilePath([], 'GET')).toBe('/profile/me');
        expect(backendProfilePath(undefined, 'PUT')).toBe('/profile/me');
        expect(backendProfilePath(['phone', 'verify'], 'POST')).toBe('/profile/me/phone/verify');
        expect(backendProfilePath(['requests', 'abc-1'], 'DELETE')).toBe('/profile/me/requests/abc-1');
        expect(backendProfilePath(['requests', 'abc'], 'POST')).toBeNull();
        expect(backendProfilePath(['..', 'admin'], 'GET')).toBeNull();
        expect(backendProfilePath([], 'DELETE')).toBeNull();
    });

    it('la administración solo lista, aprueba o rechaza', () => {
        expect(backendProfileAdminPath([], 'GET', '')).toBe('/profile/requests');
        expect(backendProfileAdminPath([], 'GET', '?status=all')).toBe('/profile/requests?status=all');
        expect(backendProfileAdminPath(['r1', 'approve'], 'POST', '')).toBe('/profile/requests/r1/approve');
        expect(backendProfileAdminPath(['r1', 'delete'], 'POST', '')).toBeNull();
    });
});
