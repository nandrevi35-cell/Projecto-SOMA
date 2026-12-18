"use client";

import { RefreshCw, WifiOff } from 'lucide-react';

const TIME = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/**
 * Aviso de que lo que se ve es la copia guardada (lib/savedCopy.ts) mientras llega lo nuevo, o
 * que no se pudo actualizar. Desaparece apenas llegan los datos del servidor.
 */
export function SavedCopyNotice({ savedAt, failed = false }: { savedAt: number | null; failed?: boolean }) {
    if (savedAt === null) return null;
    return (
        <p role="status" className={`flex items-center gap-2 rounded-2xl px-3.5 py-2 text-[13px] font-semibold ${failed ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200' : 'bg-[#1E4D2B]/[0.06] text-[#1E4D2B]'}`}>
            {failed ? <WifiOff aria-hidden className="h-4 w-4 shrink-0" /> : <RefreshCw aria-hidden className="h-4 w-4 shrink-0 animate-spin [animation-duration:1.6s]" />}
            {failed ? `No se pudo actualizar. Lo que ves se guardó el ${TIME.format(new Date(savedAt))}` : 'Actualizando…'}
        </p>
    );
}
