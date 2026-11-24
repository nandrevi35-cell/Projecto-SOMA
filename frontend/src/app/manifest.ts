import type { MetadataRoute } from 'next';

// SOMA instalable como app (PWA): con este manifiesto y el service worker (public/sw.js), Chrome en
// Android ofrece "Instalar app" y SOMA queda en la pantalla de inicio, a pantalla completa. En iPhone
// se instala desde Compartir → "Agregar a pantalla de inicio" (ver /descargar).
// Abre en /login: si ya hay sesión, el middleware lleva al panel que corresponde (socio o admin).
export default function manifest(): MetadataRoute.Manifest {
    return {
        id: '/',
        name: 'SOMA · Caja de ahorro',
        short_name: 'SOMA',
        description: 'Tus grupos de ahorro, aportes y préstamos.',
        lang: 'es-EC',
        start_url: '/login?origen=app',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F5F9F7',
        theme_color: '#1E4D2B',
        icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
    };
}
