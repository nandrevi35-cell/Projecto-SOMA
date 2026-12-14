'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { CheckCircle2, Download, EllipsisVertical, Share, SquarePlus, X } from 'lucide-react';
import { installPlatform, isSomaApp, type InstallPlatform } from '@/lib/pwa';
import { INSTALL_EVENT } from './PwaRegister';

// Estado de instalación en este navegador: qué mostrar y, si se puede, instalar con un toque.
export function useInstall() {
    const [platform, setPlatform] = useState<InstallPlatform | null>(null);
    useEffect(() => {
        const read = () => setPlatform(installPlatform({
            userAgent: navigator.userAgent,
            maxTouchPoints: navigator.maxTouchPoints,
            standalone: window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
            canPrompt: !!window.__somaInstallPrompt,
        }));
        read();
        window.addEventListener(INSTALL_EVENT, read);
        return () => window.removeEventListener(INSTALL_EVENT, read);
    }, []);
    const install = async () => {
        const ev = window.__somaInstallPrompt;
        if (!ev) return;
        await ev.prompt();
        const { outcome } = await ev.userChoice;
        window.__somaInstallPrompt = null;                     // la oferta se usa una sola vez
        window.dispatchEvent(new Event(INSTALL_EVENT));
        if (outcome === 'accepted') setPlatform('installed');
    };
    return { platform, install };
}

const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
    <li className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-sm font-bold text-white">{n}</span>
        <span className="pt-0.5 text-slate-700">{children}</span>
    </li>
);

const Key = ({ children }: { children: React.ReactNode }) => (
    <span className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 align-middle text-sm font-semibold text-slate-800">{children}</span>
);

// Instrucciones completas (página /descargar).
export function InstallApp() {
    const { platform, install } = useInstall();
    if (!platform) return <div className="h-40" aria-hidden />;
    if (platform === 'installed') {
        return <p className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-5 font-semibold text-emerald-800"><CheckCircle2 size={22} /> SOMA ya está instalada en este dispositivo.</p>;
    }
    if (platform === 'prompt') {
        return <div>
            <button type="button" onClick={install} className="inline-flex w-full items-center justify-center gap-3 rounded-2xl bg-emerald-700 px-6 py-4 text-lg font-bold text-white transition hover:bg-emerald-800">
                <Download size={22} /> Instalar SOMA
            </button>
            <p className="mt-3 text-center text-sm text-slate-500">Toca el botón y luego <strong>Instalar</strong>. SOMA aparecerá con su ícono en tu pantalla de inicio.</p>
        </div>;
    }
    if (platform === 'ios') {
        return <ol className="space-y-4">
            <Step n={1}>Abre esta página en <strong>Safari</strong>.</Step>
            <Step n={2}>Toca el botón <Key><Share size={16} /> Compartir</Key> (abajo, en el centro).</Step>
            <Step n={3}>Baja y toca <Key><SquarePlus size={16} /> Agregar a pantalla de inicio</Key>.</Step>
            <Step n={4}>Toca <strong>Agregar</strong>. SOMA aparecerá con su ícono en tu pantalla de inicio.</Step>
        </ol>;
    }
    return <ol className="space-y-4">
        <Step n={1}>Abre esta página en <strong>Chrome</strong>.</Step>
        <Step n={2}>Toca el menú <Key><EllipsisVertical size={16} /></Key> (arriba a la derecha).</Step>
        <Step n={3}>Toca <Key>Instalar aplicación</Key> (en algunos teléfonos dice <Key>Agregar a la pantalla principal</Key>)</Step>
        <Step n={4}>Confirma con <strong>Instalar</strong>. SOMA aparecerá con su ícono en tu {platform === 'desktop' ? 'computadora' : 'pantalla de inicio'}.</Step>
    </ol>;
}

// Aviso corto para el panel del socio: solo cuando el navegador ofrece instalar con un toque.
// Se puede cerrar y no vuelve a salir en este teléfono.
export function InstallBanner() {
    const { platform, install } = useInstall();
    // Se lee al montar; en el servidor y en el primer cuadro `platform` es null, así que no hay diferencia al hidratar.
    const [closed, setClosed] = useState(() => { try { return typeof window !== 'undefined' && (localStorage.getItem('soma_install_banner') === 'cerrado' || isSomaApp(navigator.userAgent)); } catch { return false; } });
    if (platform !== 'prompt' || closed) return null;
    const close = () => { setClosed(true); try { localStorage.setItem('soma_install_banner', 'cerrado'); } catch { /* sin almacenamiento */ } };
    // En el celular el botón baja a su propia fila: antes el texto quedaba en una columna de 3 palabras.
    return <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[22px] bg-white p-4 pr-12 shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)]">
        <Image src="/icons/icon-192.png" alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-xl" />
        <div className="min-w-[180px] flex-1">
            <p className="font-bold text-[#13251A]">Instala SOMA en tu celular</p>
            <p className="text-sm text-[#4B5A50]">Ábrela desde tu pantalla de inicio, como una app.</p>
        </div>
        <button type="button" onClick={install} className="press min-h-11 w-full rounded-2xl bg-[#1E4D2B] px-5 text-sm font-extrabold text-[#F6F5F0] hover:bg-[#10301B] sm:w-auto">Instalar</button>
        <button type="button" onClick={close} aria-label="Cerrar" className="absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-xl text-[#4B5A50] hover:bg-[#F6F5F0]"><X size={18} /></button>
    </div>;
}
