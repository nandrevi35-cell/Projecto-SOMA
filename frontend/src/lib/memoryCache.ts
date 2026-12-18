"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readCopy, writeCopy } from './savedCopy';

// Caché en memoria del navegador para las lecturas del panel del socio.
// Al cambiar de sección (Inicio → Pagos → Préstamo) se muestra al instante lo último que se
// cargó y se vuelve a pedir por detrás ("stale-while-revalidate"): los saldos se actualizan
// siempre, pero sin una pantalla de carga en cada toque. Vive solo en la pestaña: cerrar
// sesión recarga la página (lib/logout.ts) y lo borra. Con `persist`, además se guarda una copia
// en el navegador (lib/savedCopy.ts) que se muestra al abrir, marcada, hasta que llega lo nuevo.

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

/** Pide el dato (o se une a la petición en curso) y lo guarda (y su copia, con `persist`). */
export function loadCache<T>(key: string, fetcher: () => Promise<T>, persist = false): Promise<T> {
    const entry = (store.get(key) as Entry<T> | undefined) ?? { at: 0 };
    if (entry.inflight) return entry.inflight;
    const inflight = fetcher().then(
        (data) => {
            store.set(key, { data, at: Date.now() });
            if (persist) writeCopy(key, data);
            return data;
        },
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
export function useCachedResource<T>(key: string | null, fetcher: () => Promise<T>, options: { persist?: boolean } = {}) {
    const persist = options.persist === true;
    // El dato se guarda junto a su clave: si la clave cambia, se muestra lo que haya en caché
    // para la nueva (sin un setState dentro de un efecto) hasta que llegue la respuesta.
    // Sin nada en memoria (página recién abierta), con `persist` se muestra la copia guardada
    // mientras llega lo nuevo. Se lee al dibujar: los paneles del socio solo se dibujan en el
    // navegador (su layout espera a confirmar la sesión), así que no hay HTML del servidor que
    // contradecir.
    const fallback = useMemo<{ data?: T; savedAt: number | null }>(() => {
        if (!key) return { savedAt: null };
        const memory = peekCache<T>(key);
        if (memory !== undefined || !persist) return { data: memory, savedAt: null };
        const copy = readCopy<T>(key);
        return copy ? { data: copy.data, savedAt: copy.savedAt } : { savedAt: null };
    }, [key, persist]);
    const [state, setState] = useState<{ key: string | null; data?: T }>({ key: null });
    const fresh = state.key === key && state.data !== undefined;
    const data = fresh ? state.data : fallback.data;
    // Cuándo se guardó la copia que se está mostrando; null si lo que se ve ya llegó del servidor.
    const savedAt = fresh ? null : fallback.savedAt;
    const [error, setError] = useState('');
    // La función que pide el dato cambia en cada render; se guarda la última sin volver a pedir.
    const fetcherRef = useRef(fetcher);
    useEffect(() => { fetcherRef.current = fetcher; });

    const refresh = useCallback(async () => {
        if (!key) return undefined;
        try {
            const fresh = await loadCache(key, () => fetcherRef.current(), persist);
            setState({ key, data: fresh });
            setError('');
            return fresh;
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudo cargar.');
            return undefined;
        }
    }, [key, persist]);

    useEffect(() => {
        if (key) void refresh();
    }, [key, refresh]);

    return { data, savedAt, error, loading: data === undefined && !error, refresh };
}
