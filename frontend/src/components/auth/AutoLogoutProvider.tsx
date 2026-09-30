"use client";

import { useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';

const TIMEOUT_MS = 15 * 60 * 1000; // 15 minutos de inactividad

export function AutoLogoutProvider({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const loggingOutRef = useRef(false);
    const sessionIdRef = useRef<string | null>(null);

    const handleLogout = useCallback(async (reason: 'timeout' | 'expired' | 'replaced' = 'timeout') => {
        if (loggingOutRef.current) return;
        loggingOutRef.current = true;
        try {
            const response = await fetch('/api/auth/logout', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId: sessionIdRef.current }),
            });
            const result = await response.json();
            if (result.superseded) {
                loggingOutRef.current = false;
                window.location.reload();
                return;
            }
            localStorage.removeItem('soma_user');
        } catch (error) {
            console.error('Logout failed', error);
        }
        router.replace(`/login?reason=${reason}`);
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
                const status = await originalFetch('/api/auth/session', { cache: 'no-store' }).catch(() => null);
                if (status?.status === 401) {
                    const data = await status.json().catch(() => ({}));
                    void handleLogout(data.code === 'SESSION_REPLACED' ? 'replaced' : 'expired');
                }
            }
            return response;
        };

        return () => {
            window.fetch = originalFetch;
        };
    }, [handleLogout]);

    useEffect(() => {
        let cancelled = false;
        let checking = false;
        const checkSession = async () => {
            if (checking || loggingOutRef.current || document.visibilityState === 'hidden') return;
            checking = true;
            try {
                const response = await fetch('/api/auth/session', { cache: 'no-store' });
                const data = await response.json();
                if (cancelled) return;
                if (response.ok) sessionIdRef.current = data.sessionId;
                else if (response.status === 401) {
                    void handleLogout(data.code === 'SESSION_REPLACED' ? 'replaced' : 'expired');
                }
            } catch { /* Una caída de red no cierra una sesión válida. */ }
            finally { checking = false; }
        };
        void checkSession();
        const interval = setInterval(checkSession, 15000);
        window.addEventListener('focus', checkSession);
        document.addEventListener('visibilitychange', checkSession);
        return () => {
            cancelled = true;
            clearInterval(interval);
            window.removeEventListener('focus', checkSession);
            document.removeEventListener('visibilitychange', checkSession);
        };
    }, [handleLogout]);

    return <>{children}</>;
}
