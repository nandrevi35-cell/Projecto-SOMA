'use client';

import { useEffect } from 'react';

// Marca <html data-interacted> con el primer toque o tecla. Las entradas de pantalla
// (`screen-enter`, `tab-enter` en globals.css) solo se animan después: en la primera carga
// el contenido se pinta de inmediato y no retrasa la pintura principal (LCP); al cambiar
// de sección, que siempre empieza con un toque, sí entra con su animación.
export function InteractionMarker() {
    useEffect(() => {
        const root = document.documentElement;
        const mark = () => { root.dataset.interacted = ''; };
        window.addEventListener('pointerdown', mark, { once: true, capture: true, passive: true });
        window.addEventListener('keydown', mark, { once: true, capture: true });
        return () => {
            window.removeEventListener('pointerdown', mark, { capture: true });
            window.removeEventListener('keydown', mark, { capture: true });
        };
    }, []);
    return null;
}
