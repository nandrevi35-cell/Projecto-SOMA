'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Loader2, MessageCircle, X } from 'lucide-react';

interface MessagePreview {
    id: string;
    category: string;
    label: string;
    message: string;
}

function FormattedMessage({ text }: { text: string }) {
    return <div className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--soma-ink)]">
        {text.split('\n').map((line, lineIndex) => <div key={lineIndex} className={line ? '' : 'h-3'}>
            {line.split(/(\*[^*]+\*)/g).map((part, index) => part.startsWith('*') && part.endsWith('*')
                ? <strong key={index} className="font-bold">{part.slice(1, -1)}</strong>
                : <span key={index}>{part}</span>)}
        </div>)}
    </div>;
}

export default function MessageCatalogModal({ groupId, onClose }: { groupId: string; onClose: () => void }) {
    const [items, setItems] = useState<MessagePreview[]>([]);
    const [selectedId, setSelectedId] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);

    useEffect(() => {
        let active = true;
        fetch(`/api/admin/groups/${groupId}/notifications/catalog-preview`)
            .then(response => { if (!response.ok) throw new Error('preview'); return response.json(); })
            .then((data: MessagePreview[]) => { if (active) { setItems(data); setSelectedId(data[0]?.id || ''); } })
            .catch(() => { if (active) setError(true); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [groupId]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    const categories = useMemo(() => [...new Set(items.map(item => item.category))], [items]);
    const selected = items.find(item => item.id === selectedId) || items[0];

    return <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="message-catalog-title">
        <div className="flex h-[100dvh] w-full max-w-6xl flex-col overflow-hidden bg-[var(--soma-paper)] shadow-2xl sm:h-[min(90dvh,820px)] sm:rounded-3xl" style={{
            '--soma-paper': '#f6f8f5', '--soma-ink': '#18312b', '--soma-green': '#087b61', '--soma-pale': '#e5f3ec',
            fontFamily: 'var(--font-geist-sans)',
        } as CSSProperties}>
            <header className="flex items-start justify-between gap-3 border-b border-emerald-950/10 bg-white px-4 py-4 sm:px-7 sm:py-5">
                <div className="min-w-0">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--soma-green)]">Manual de voz · SOMA</p>
                    <h2 id="message-catalog-title" className="mt-1 text-xl font-black tracking-tight text-[var(--soma-ink)] sm:text-2xl">Galería de mensajes</h2>
                    <p className="mt-1 text-xs text-slate-500 sm:text-sm">Ejemplos con datos ficticios. Esta pantalla no envía mensajes.</p>
                </div>
                <button type="button" onClick={onClose} aria-label="Cerrar galería" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><X className="h-5 w-5" /></button>
            </header>

            {loading ? <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" /> Cargando ejemplos…</div>
                : error ? <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-rose-700">No se pudo cargar el catálogo. Inténtalo de nuevo más tarde.</div>
                    : <div className="grid min-h-0 flex-1 grid-rows-[auto_1fr] lg:grid-cols-[290px_1fr] lg:grid-rows-1">
                        <nav aria-label="Tipos de mensajes" className="min-h-0 border-b border-emerald-950/10 bg-white lg:overflow-y-auto lg:border-b-0 lg:border-r">
                            <div className="flex gap-2 overflow-x-auto p-3 lg:block lg:space-y-5 lg:p-5">
                                {categories.map(category => <div key={category} className="flex shrink-0 items-center gap-2 lg:block">
                                    <h3 className="hidden px-2 font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400 lg:mb-2 lg:block">{category}</h3>
                                    <div className="flex gap-2 lg:flex-col lg:gap-1">
                                        {items.filter(item => item.category === category).map(item => <button
                                            key={item.id} type="button" onClick={() => setSelectedId(item.id)} aria-current={selected?.id === item.id ? 'true' : undefined}
                                            className={`min-h-10 shrink-0 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors lg:w-full lg:text-sm ${selected?.id === item.id ? 'bg-[var(--soma-pale)] text-[var(--soma-green)]' : 'text-slate-600 hover:bg-slate-50'}`}>
                                            {item.label}
                                        </button>)}
                                    </div>
                                </div>)}
                            </div>
                        </nav>

                        <div className="min-h-0 overflow-y-auto px-4 py-5 sm:px-8 sm:py-7">
                            {selected && <div className="mx-auto max-w-xl">
                                <div className="mb-5 flex items-start justify-between gap-3">
                                    <div><p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--soma-green)]">{selected.category}</p><h3 className="mt-1 text-lg font-black text-[var(--soma-ink)]">{selected.label}</h3></div>
                                    <span className="rounded-full border border-emerald-200 bg-white px-3 py-1 font-mono text-[10px] font-semibold text-emerald-800">VISTA PREVIA</span>
                                </div>
                                <div className="rounded-[2rem] border border-emerald-950/10 bg-[#e7e4dc] p-3 shadow-[0_18px_55px_-35px_rgba(17,53,40,0.45)] sm:p-6">
                                    <div className="mb-4 flex items-center gap-3 rounded-2xl bg-white/90 px-4 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--soma-green)] text-white"><MessageCircle className="h-4 w-4" /></span><div><p className="text-sm font-bold text-[var(--soma-ink)]">SOMA</p><p className="text-[11px] text-slate-500">Mensaje de ejemplo</p></div></div>
                                    <div className="ml-auto max-w-[95%] rounded-2xl rounded-tr-sm bg-[#dcf6de] p-4 shadow-sm sm:p-5"><FormattedMessage text={selected.message} /></div>
                                </div>
                                <p className="mt-4 text-xs leading-relaxed text-slate-500">El mensaje real conserva esta estructura, pero utiliza el nombre, importes y estado calculados al generar el aviso.</p>
                            </div>}
                        </div>
                    </div>}
        </div>
    </div>;
}
