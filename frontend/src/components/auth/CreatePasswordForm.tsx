"use client";

import React, { useState } from 'react';
import { AlertCircle, Check, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { PASSWORD_MIN_LENGTH, isValidCedula, onlyDigits, passwordChecks, passwordReady } from '@/lib/accountActivation';

/**
 * «Crea tu contraseña» (docs/activacion-de-cuentas.md): quien entra con la contraseña
 * provisional (su cédula) crea aquí la suya, sin códigos por WhatsApp. En el login llega con
 * la cédula y la contraseña actual ya escritas; en /activar (la app Android) se piden aquí.
 */
export function CreatePasswordForm({ cedula: knownCedula, currentPassword: knownCurrent, onDone }: {
    cedula?: string;
    currentPassword?: string;
    onDone: (cedula: string, newPassword: string) => Promise<void> | void;
}) {
    const [cedula, setCedula] = useState(onlyDigits(knownCedula || '', 10));
    const [current, setCurrent] = useState(knownCurrent ?? '');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [show, setShow] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const askCurrent = knownCurrent === undefined;

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError('');
        if (!isValidCedula(cedula)) return setError('Revisa tu número de cédula: deben ser 10 dígitos válidos.');
        if (!current) return setError('Escribe tu contraseña actual. Si es tu primera vez, es tu número de cédula.');
        if (!passwordReady(password, confirm, cedula)) return setError('Tu contraseña todavía no cumple todos los requisitos.');
        setLoading(true);
        try {
            const res = await fetch('/api/auth/change-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cedula, currentPassword: current, newPassword: password }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.success === false) {
                const message = Array.isArray(data.message) ? data.message.join(' · ') : data.message;
                throw new Error(message || 'No pudimos guardar tu contraseña. Inténtalo de nuevo.');
            }
            await onDone(cedula, password);
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
        }
    };

    const checks = passwordChecks(password, confirm, cedula);
    const inputClass = 'w-full py-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-slate-900 font-medium text-base';

    return (
        <form onSubmit={submit} className="space-y-5">
            {askCurrent && (
                <>
                    <label className="block space-y-2">
                        <span className="text-sm font-bold text-slate-700">Número de cédula</span>
                        <input inputMode="numeric" autoComplete="username" autoFocus={!cedula} value={cedula}
                            onChange={(e) => setCedula(onlyDigits(e.target.value, 10))}
                            className={`${inputClass} px-4 tracking-widest`} placeholder="1712345678" />
                    </label>
                    <label className="block space-y-2">
                        <span className="text-sm font-bold text-slate-700">Contraseña actual</span>
                        <input type="password" autoComplete="current-password" autoFocus={!!cedula} value={current}
                            onChange={(e) => setCurrent(e.target.value)}
                            className={`${inputClass} px-4`} placeholder="La primera vez es tu número de cédula" />
                    </label>
                </>
            )}
            {(['password', 'confirm'] as const).map((field) => (
                <label key={field} className="block space-y-2">
                    <span className="text-sm font-bold text-slate-700">{field === 'password' ? 'Nueva contraseña' : 'Repite la contraseña'}</span>
                    <div className="relative">
                        <input
                            type={show ? 'text' : 'password'} autoComplete="new-password"
                            autoFocus={!askCurrent && field === 'password'}
                            value={field === 'password' ? password : confirm}
                            onChange={(e) => (field === 'password' ? setPassword : setConfirm)(e.target.value)}
                            className={`${inputClass} pl-4 pr-12`}
                            placeholder={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres`}
                        />
                        {field === 'password' && (
                            <button type="button" onClick={() => setShow((v) => !v)}
                                aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-slate-500 hover:text-slate-700">
                                {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                            </button>
                        )}
                    </div>
                </label>
            ))}
            <ul className="space-y-1.5" aria-label="Requisitos de la contraseña">
                {checks.map((check) => (
                    <li key={check.id} className={`flex items-center gap-2 text-sm ${check.ok ? 'text-emerald-700' : 'text-slate-500'}`}>
                        <Check className={`h-4 w-4 ${check.ok ? 'opacity-100' : 'opacity-30'}`} />
                        {check.label}
                    </li>
                ))}
            </ul>
            {error && (
                <div role="alert" className="flex items-center gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-medium text-red-700">
                    <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
                    {error}
                </div>
            )}
            <button type="submit" disabled={loading || !passwordReady(password, confirm, cedula)}
                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : <>Guardar contraseña <ShieldCheck className="w-5 h-5" /></>}
            </button>
        </form>
    );
}
