"use client";

import { useCallback, useEffect, useRef, useState } from 'react';

// Caché en memoria del navegador para las lecturas del panel del socio.
// Al cambiar de sección (Inicio → Pagos → Préstamo) se muestra al instante lo último que se
// cargó y se vuelve a pedir por detrás ("stale-while-revalidate"): los saldos se actualizan
// siempre, pero sin una pantalla de carga en cada toque. Vive solo en la pestaña: cerrar
// sesión recarga la página (lib/logout.ts) y lo borra. No se guarda nada en disco.

interface Entry<T> {
    data?: T;
    at: number;              // cuándo llegó el último dato
    inflight?: Promise<T>;   // petición en curso: dos pantallas que piden lo mismo la comparten
}

const store = new Map<string, Entry<unknown>>();

/** Lo último guardado para esta clave, si hay. */
export function peekCache<T>(key: string): T | undefined {
    return store.get(key)?.data as T | undefined;
}

/** Pide el dato (o se une a la petición en curso) y lo guarda. */
export function loadCache<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const entry = (store.get(key) as Entry<T> | undefined) ?? { at: 0 };
    if (entry.inflight) return entry.inflight;
    const inflight = fetcher().then(
        (data) => { store.set(key, { data, at: Date.now() }); return data; },
        (error) => { store.set(key, { data: entry.data, at: entry.at }); throw error; },
    );
    store.set(key, { ...entry, inflight });
    return inflight;
}

export function clearCache(key?: string): void {
    if (key === undefined) store.clear();
    else store.delete(key);
}

/**
 * Lectura con caché: `data` aparece de inmediato si ya se cargó antes y se refresca por
 * detrás en cada montaje. `key = null` no pide nada (p. ej. todavía no se sabe el socio).
 * Un error solo se muestra si no hay ningún dato que enseñar.
 */
export function useCachedResource<T>(key: string | null, fetcher: () => Promise<T>) {
    // El dato se guarda junto a su clave: si la clave cambia, se muestra lo que haya en caché
    // para la nueva (sin un setState dentro de un efecto) hasta que llegue la respuesta.
    const [state, setState] = useState<{ key: string | null; data?: T }>(() => ({ key, data: key ? peekCache<T>(key) : undefined }));
    const data = state.key === key ? state.data : (key ? peekCache<T>(key) : undefined);
    const [error, setError] = useState('');
    // La función que pide el dato cambia en cada render; se guarda la última sin volver a pedir.
    const fetcherRef = useRef(fetcher);
    useEffect(() => { fetcherRef.current = fetcher; });

    const refresh = useCallback(async () => {
        if (!key) return undefined;
        try {
            const fresh = await loadCache(key, () => fetcherRef.current());
            setState({ key, data: fresh });
            setError('');
            return fresh;
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudo cargar.');
            return undefined;
        }
    }, [key]);

    useEffect(() => {
        if (key) void refresh();
    }, [key, refresh]);

    return { data, error, loading: data === undefined && !error, refresh };
}
