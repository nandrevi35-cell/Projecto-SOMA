'use client';

import { useState } from 'react';
import { X } from 'lucide-react';

/**
 * Abrir o renombrar una cuenta adicional (docs/cuenta-adicional.md). El nombre es opcional:
 * vacío, la cuenta se llama por su número («Cuenta 2»). Se guarda como «Cuenta <nombre>»,
 * así los avisos al dueño dicen «tu cuenta «Mateo»».
 */
export default function ExtraAccountNameDialog({ ownerName, currentLabel, busy, onSubmit, onClose }: {
    ownerName: string;
    /** «Cuenta 2» al renombrar; undefined al abrir una cuenta nueva. */
    currentLabel?: string;
    busy: boolean;
    onSubmit: (name: string) => void;
    onClose: () => void;
}) {
    const renaming = currentLabel !== undefined;
    const initial = renaming && !/^Cuenta \d+$/.test(currentLabel) ? currentLabel.replace(/^Cuenta\s+/, '') : '';
    const [name, setName] = useState(initial);
    const trimmed = name.trim().replace(/^cuenta\s+/i, '');
    const preview = trimmed ? `Cuenta ${trimmed}` : renaming ? 'su número (Cuenta 2, Cuenta 3…)' : 'Cuenta 2 (por número)';

    return (
        <div className="soma-sheet fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={busy ? undefined : onClose}>
            <form
                role="dialog"
                aria-modal="true"
                aria-labelledby="extra-account-title"
                onClick={(event) => event.stopPropagation()}
                onSubmit={(event) => { event.preventDefault(); onSubmit(trimmed); }}
                className="relative w-full max-w-md rounded-[26px] bg-white p-6 shadow-2xl"
            >
                <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100">
                    <X className="h-5 w-5" />
                </button>
                <h2 id="extra-account-title" className="pr-10 font-display text-xl font-extrabold text-[#1E4D2B]">
                    {renaming ? 'Nombre de la cuenta' : 'Abrir una cuenta adicional'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                    {renaming
                        ? <>Cuenta adicional de <b>{ownerName}</b>.</>
                        : <>Para <b>{ownerName}</b>. Tendrá sus propias cuotas, préstamos y reparto, como un socio más. Sus avisos le llegan a esta persona y la ve desde su panel.</>}
                </p>
                <label className="mt-5 block text-sm font-bold text-slate-800" htmlFor="extra-account-name">
                    Nombre <span className="font-normal text-slate-500">(opcional)</span>
                </label>
                <div className="mt-1 flex min-h-12 items-center rounded-2xl border border-slate-300 bg-white px-3 focus-within:border-[#1E4D2B]">
                    <span className="mr-1 text-base text-slate-500">Cuenta</span>
                    <input
                        id="extra-account-name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        maxLength={30}
                        autoFocus
                        placeholder="Mateo, Navidad, 2…"
                        className="min-w-0 flex-1 bg-transparent py-3 text-base text-slate-900 outline-none"
                    />
                </div>
                <p className="mt-2 text-xs text-slate-500">Se llamará <b>{preview}</b>. Así la ve {ownerName.split(' - ').pop()?.split(' ')[0] || 'el socio'} en su panel y en sus avisos.</p>
                <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <button type="button" onClick={onClose} disabled={busy} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-600 ring-1 ring-slate-200">Cancelar</button>
                    <button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-[#1E4D2B] px-5 text-sm font-bold text-white disabled:opacity-60">
                        {busy ? 'Guardando…' : renaming ? 'Guardar nombre' : 'Abrir cuenta'}
                    </button>
                </div>
            </form>
        </div>
    );
}
