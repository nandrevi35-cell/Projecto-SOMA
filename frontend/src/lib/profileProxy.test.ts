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
        expect(backendProfilePath(['deletion'], 'POST')).toBe('/profile/me/deletion');
        expect(backendProfilePath(['deletion', 'd-1'], 'DELETE')).toBe('/profile/me/deletion/d-1');
        expect(backendProfilePath(['deletion'], 'GET')).toBeNull();
    });

    it('la administración solo lista, aprueba o rechaza', () => {
        expect(backendProfileAdminPath([], 'GET', '')).toBe('/profile/requests');
        expect(backendProfileAdminPath([], 'GET', '?status=all')).toBe('/profile/requests?status=all');
        expect(backendProfileAdminPath(['r1', 'approve'], 'POST', '')).toBe('/profile/requests/r1/approve');
        expect(backendProfileAdminPath(['r1', 'delete'], 'POST', '')).toBeNull();
    });

    it('la administración atiende las solicitudes de eliminar la cuenta', () => {
        expect(backendProfileAdminPath(['deletion'], 'GET', '')).toBe('/profile/deletion-requests');
        expect(backendProfileAdminPath(['deletion'], 'GET', '?status=all')).toBe('/profile/deletion-requests?status=all');
        expect(backendProfileAdminPath(['deletion', 'd1', 'complete'], 'POST', '')).toBe('/profile/deletion-requests/d1/complete');
        expect(backendProfileAdminPath(['deletion', 'd1', 'reject'], 'POST', '')).toBe('/profile/deletion-requests/d1/reject');
        expect(backendProfileAdminPath(['deletion', 'd1', 'approve'], 'POST', '')).toBeNull();
        expect(backendProfileAdminPath(['deletion', 'd1'], 'POST', '')).toBeNull();
    });
});
