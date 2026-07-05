'use client';

import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

const CHECK_INTERVAL_MS = 4 * 60 * 1000; // 4 minutos

// Detecta cuando hubo un deploy nuevo mientras la pestaña seguía abierta. Un redeploy en el
// servidor NO actualiza el JS ya cargado en el navegador -- solo recargando la página se toma
// el código nuevo. Sin esto, un admin puede quedarse usando una versión vieja del panel sin
// darse cuenta (p. ej. un botón que ya no manda los parámetros que la UI dice mandar).
export function VersionWatcher() {
    const buildIdRef = useRef<string | null>(null);
    const notifiedRef = useRef(false);

    useEffect(() => {
        let cancelled = false;

        const fetchBuildId = async (): Promise<string | null> => {
            try {
                const res = await fetch('/api/build-id', { cache: 'no-store' });
                if (!res.ok) return null;
                const data = await res.json();
                return data.buildId || null;
            } catch {
                return null;
            }
        };

        const check = async () => {
            const current = await fetchBuildId();
            if (cancelled || !current) return;

            if (buildIdRef.current === null) {
                buildIdRef.current = current;
                return;
            }

            if (current !== buildIdRef.current && !notifiedRef.current) {
                notifiedRef.current = true;
                toast('Hay una versión nueva de SOMA disponible', {
                    description: 'Recarga la página para usar los últimos cambios.',
                    duration: Infinity,
                    action: {
                        label: 'Recargar',
                        onClick: () => window.location.reload(),
                    },
                });
            }
        };

        check();
        const interval = setInterval(check, CHECK_INTERVAL_MS);
        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, []);

    return null;
}
