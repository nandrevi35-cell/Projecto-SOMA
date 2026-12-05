'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

/**
 * Código único de un grupo (p. ej. SOMA-7K3Q) con botón para copiarlo. Se envía dentro del
 * grupo de WhatsApp desde el número de SOMA para vincularlo (docs/comprobantes-varios-grupos.md).
 */
export default function GroupCodeChip({ code, tone = 'light' }: { code?: string | null; tone?: 'light' | 'dark' }) {
    const [copied, setCopied] = useState(false);
    if (!code) return null;

    async function copy() {
        try {
            await navigator.clipboard.writeText(code!);
            setCopied(true);
            toast.success(`Código ${code} copiado`);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error('No se pudo copiar; escríbelo a mano');
        }
    }

    const styles = tone === 'dark'
        ? 'bg-white/10 text-[#F6F5F0] ring-white/20 hover:bg-white/15'
        : 'bg-[#FBF7EC] text-[#6b5216] ring-[#C9A24A]/40 hover:bg-[#F5ECD3]';
    return (
        <button type="button" onClick={copy} aria-label={`Copiar el código ${code}`} title="Copiar código del grupo"
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-mono text-sm font-bold tracking-wider ring-1 transition sm:min-h-9 ${styles}`}>
            {code}
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4 opacity-70" aria-hidden="true" />}
        </button>
    );
}
