/**
 * Rutas del backend para el perfil (docs/perfil.md). El socio: `/api/user/profile[/...]` →
 * `/profile/me[/...]`, que el backend resuelve con la sesión. La administración:
 * `/api/admin/profile-requests[/...]` → `/profile/requests[/...]`. Lista cerrada: null si no.
 */
const SAFE = /^[A-Za-z0-9-]+$/;

export function backendProfilePath(path: string[] | undefined, method: string): string | null {
    const parts = path ?? [];
    if (parts.some((part) => !SAFE.test(part))) return null;
    const [a, b, c] = parts;
    if (parts.length === 0 && (method === 'GET' || method === 'PUT')) return '/profile/me';
    if (a === 'phone' && parts.length === 1 && method === 'POST') return '/profile/me/phone';
    if (a === 'phone' && b === 'verify' && parts.length === 2 && method === 'POST') return '/profile/me/phone/verify';
    if (a === 'requests' && parts.length === 1 && method === 'POST') return '/profile/me/requests';
    if (a === 'requests' && b && parts.length === 2 && method === 'DELETE') return `/profile/me/requests/${b}`;
    // «Eliminar mi cuenta» (docs/eliminar-cuenta.md).
    if (a === 'deletion' && parts.length === 1 && method === 'POST') return '/profile/me/deletion';
    if (a === 'deletion' && b && parts.length === 2 && method === 'DELETE') return `/profile/me/deletion/${b}`;
    void c;
    return null;
}

export function backendProfileAdminPath(path: string[] | undefined, method: string, search: string): string | null {
    const parts = path ?? [];
    if (parts.some((part) => !SAFE.test(part))) return null;
    // Solicitudes de eliminar la cuenta: `/api/admin/profile-requests/deletion[/<id>/complete|reject]`.
    if (parts[0] === 'deletion') {
        if (parts.length === 1 && method === 'GET') return `/profile/deletion-requests${search === '?status=all' ? search : ''}`;
        if (parts.length === 3 && method === 'POST' && (parts[2] === 'complete' || parts[2] === 'reject')) return `/profile/deletion-requests/${parts[1]}/${parts[2]}`;
        return null;
    }
    if (parts.length === 0 && method === 'GET') return `/profile/requests${search === '?status=all' ? search : ''}`;
    if (parts.length === 2 && method === 'POST' && (parts[1] === 'approve' || parts[1] === 'reject')) return `/profile/requests/${parts[0]}/${parts[1]}`;
    return null;
}
