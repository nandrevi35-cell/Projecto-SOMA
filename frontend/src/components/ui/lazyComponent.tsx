'use client';

import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

/**
 * Un componente que se descarga cuando hace falta, SIN Suspense.
 *
 * `next/dynamic` (React.lazy) muestra el fallback y, cuando el código llega, React retiene el
 * contenido ~300 ms más para no parpadear. Medido en el detalle de grupo con el código ya en
 * caché: Caja pasaba de 0,74 s a 0,98 s de LCP. Aquí, si el módulo ya está cargado (porque
 * se pidió con `preload()` mientras llegaban los datos), el componente se pinta en el mismo
 * render; si no, muestra `fallback` y se pinta apenas llega.
 *
 * `load` debe ser `() => import('ruta-literal')` para que el empaquetador lo separe.
 */
export function lazyComponent<P extends object>(
    load: () => Promise<{ default: ComponentType<P> }>,
    fallback: ReactNode = null,
) {
    let Loaded: ComponentType<P> | null = null;
    let pending: Promise<void> | null = null;
    const preload = () => {
        pending ??= load().then(
            (module) => { Loaded = module.default; },
            (error) => { pending = null; throw error; },
        );
        return pending;
    };

    function LazyComponent(props: P) {
        // El componente cargado va en el estado (no se lee `Loaded` al renderizar): con
        // React Compiler, la salida se memoriza según props y estado, y un cambio en una
        // variable del módulo no la renovaba (el fallback quedaba para siempre).
        const [Component, setComponent] = useState<ComponentType<P> | null>(() => Loaded);
        useEffect(() => {
            if (Component) return;
            let active = true;
            // Un fallo de red deja el fallback; al volver a montar se reintenta.
            preload().then(() => { if (active) setComponent(() => Loaded); }, () => {});
            return () => { active = false; };
        }, [Component]);
        return Component ? <Component {...props} /> : <>{fallback}</>;
    }
    LazyComponent.preload = preload;
    return LazyComponent;
}
