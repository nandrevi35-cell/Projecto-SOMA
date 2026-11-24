'use client';

import { useEffect } from 'react';

// Evento que Chrome/Edge disparan cuando la página se puede instalar (no está en los tipos del DOM).
export interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
    interface Window { __somaInstallPrompt?: BeforeInstallPromptEvent | null }
}

export const INSTALL_EVENT = 'soma:install-available';

// Registra el service worker (public/sw.js) y guarda la oferta de instalación del navegador, que
// llega una sola vez y muy temprano, antes de que se monte el botón "Instalar" de cualquier página.
// En desarrollo no se registra: el código de `next dev` cambia sin cambiar de nombre y quedaría viejo.
export function PwaRegister() {
    useEffect(() => {
        const onPrompt = (e: Event) => {
            e.preventDefault();                                  // el botón de SOMA decide cuándo mostrarlo
            window.__somaInstallPrompt = e as BeforeInstallPromptEvent;
            window.dispatchEvent(new Event(INSTALL_EVENT));
        };
        const onInstalled = () => {
            window.__somaInstallPrompt = null;
            window.dispatchEvent(new Event(INSTALL_EVENT));
        };
        window.addEventListener('beforeinstallprompt', onPrompt);
        window.addEventListener('appinstalled', onInstalled);
        if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
            navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* sin SW, SOMA sigue funcionando como web */ });
        }
        return () => {
            window.removeEventListener('beforeinstallprompt', onPrompt);
            window.removeEventListener('appinstalled', onInstalled);
        };
    }, []);
    return null;
}
