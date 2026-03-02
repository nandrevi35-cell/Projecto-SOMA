"use client";

import { useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';

const TIMEOUT_MS = 20 * 60 * 1000; // 20 Minutes

export function AutoLogoutProvider({ children }: { children: React.ReactNode }) {
    const router = useRouter();

    const handleLogout = useCallback(async () => {
        try {
            await fetch('/api/auth/logout', { method: 'POST' });
            router.push('/login?reason=timeout');
        } catch (error) {
            console.error('Logout failed', error);
            router.push('/login');
        }
    }, [router]);

    useEffect(() => {
        let timeoutId: NodeJS.Timeout;

        const resetTimer = () => {
            if (timeoutId) clearTimeout(timeoutId);
            timeoutId = setTimeout(handleLogout, TIMEOUT_MS);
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

    return <>{children}</>;
}
