import { clearCopies } from './savedCopy';

// Cierre de sesión manual (botones "Cerrar sesión" del admin y del socio).
// Borra la cookie en el servidor ANTES de ir a /login: si no, el middleware ve la sesión viva y
// devuelve al panel (así fallaba el botón del admin, que solo navegaba a /login). Se navega con
// recarga completa para que no quede ninguna página del panel en la caché del router de Next.
export async function logout(): Promise<void> {
    try {
        await fetch('/api/auth/logout', { method: 'POST' });
    } catch { /* sin red: igual se limpia lo local; la cookie vence sola */ }
    try { localStorage.removeItem('soma_user'); } catch { /* sin almacenamiento */ }
    // Las copias de sus pantallas (lib/savedCopy.ts) no se quedan en el navegador.
    clearCopies();
    window.location.replace('/login');
}
