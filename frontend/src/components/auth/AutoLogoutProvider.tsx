"use client";

import { useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';

const TIMEOUT_MS = 15 * 60 * 1000; // 15 minutos de inactividad

export function AutoLogoutProvider({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const loggingOutRef = useRef(false);

    const handleLogout = useCallback(async (reason: 'timeout' | 'expired' = 'timeout') => {
        if (loggingOutRef.current) return;
        loggingOutRef.current = true;
        try {
            await fetch('/api/auth/logout', { method: 'POST' });
        } catch (error) {
            console.error('Logout failed', error);
        } finally {
            router.push(`/login?reason=${reason}`);
        }
    }, [router]);

    useEffect(() => {
        let timeoutId: NodeJS.Timeout;

        const resetTimer = () => {
            if (timeoutId) clearTimeout(timeoutId);
            timeoutId = setTimeout(() => handleLogout('timeout'), TIMEOUT_MS);
        };

        // Events to monitor
        const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'mousemove'];

        // Setup listeners
        events.forEach(event => {
            document.addEventListener(event, resetTimer);
        });

        // Initial start
        resetTimer();

        // Cleanup
        return () => {
            if (timeoutId) clearTimeout(timeoutId);
            events.forEach(event => {
                document.removeEventListener(event, resetTimer);
            });
        };
    }, [handleLogout]);

    // El JWT del backend dura 12h (ver signOptions en app.module.ts). Antes de esto,
    // cuando vencía, cada página que llamaba a /api/admin/* recibía un 401 y se quedaba
    // en silencio (proxyToBackend solo reenvía el status, las páginas ignoran !res.ok)
    // -- por eso el panel se veía "sin datos" en vez de avisar que había que reloguear.
    // Se intercepta window.fetch una sola vez acá (mismo provider global del admin
    // layout) para que CUALQUIER 401 de /api/* fuerce logout + redirección a login,
    // sin tener que tocar cada fetch individual de cada página.
    useEffect(() => {
        const originalFetch = window.fetch.bind(window);
        window.fetch = async (...args: Parameters<typeof fetch>) => {
            const response = await originalFetch(...args);
            const input = args[0];
            const url = typeof input === 'string' ? input : (input as Request).url;
            if (response.status === 401 && url.startsWith('/api/') && !url.startsWith('/api/auth/')) {
                handleLogout('expired');
            }
            return response;
        };

        return () => {
            window.fetch = originalFetch;
        };
    }, [handleLogout]);

    return <>{children}</>;
}
