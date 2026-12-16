"use client";

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowRight, Check, ChevronLeft, Eye, EyeOff, IdCard, KeyRound, Loader2, MessageCircle, ShieldCheck } from 'lucide-react';
import {
    PASSWORD_MIN_LENGTH, RESEND_COOLDOWN_SECONDS, isCodeError, isValidCedula, isValidCode,
    maskedPhone, onlyDigits, passwordChecks, passwordReady,
} from '@/lib/accountActivation';

// «Recupera tu contraseña» (docs/activacion-de-cuentas.md): cédula → código de 6 dígitos al
// WhatsApp registrado → nueva contraseña. Solo para quien ya tiene contraseña propia y la
// olvidó: una cuenta nueva entra con su cédula (sin código) y crea la suya al entrar.

type Step = 1 | 2 | 3 | 4;

const STEPS: { n: 1 | 2 | 3; label: string; icon: typeof IdCard }[] = [
    { n: 1, label: 'Tu cédula', icon: IdCard },
    { n: 2, label: 'Código de WhatsApp', icon: MessageCircle },
    { n: 3, label: 'Nueva contraseña', icon: KeyRound },
];

export default function RecuperarPage() {
    // La cédula llega en la URL (?cedula=): vacía al generar la página y leída al hidratar, así
    // el formulario se pinta sin esperar al JavaScript.
    const search = useSyncExternalStore(() => () => {}, () => window.location.search, () => '');
    const cedula = onlyDigits(new URLSearchParams(search).get('cedula') || '', 10);
    return <RecuperarInner key={cedula} initialCedula={cedula} />;
}

async function post(url: string, body: unknown) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
        const message = Array.isArray(data.message) ? data.message.join(' · ') : data.message;
        throw new Error(message || 'No pudimos completar la solicitud. Inténtalo de nuevo.');
    }
    return data;
}

function RecuperarInner({ initialCedula }: { initialCedula: string }) {
    const router = useRouter();

    const [step, setStep] = useState<Step>(1);
    const [cedula, setCedula] = useState(initialCedula);
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [phoneHint, setPhoneHint] = useState<string | null>(null);
    const [cooldown, setCooldown] = useState(0);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
        return () => clearTimeout(timer);
    }, [cooldown]);

    const title = 'Recupera tu contraseña';

    const requestCode = async (e?: React.FormEvent) => {
        e?.preventDefault();
        setError('');
        if (!isValidCedula(cedula)) return setError('Revisa tu número de cédula: deben ser 10 dígitos válidos.');
        setLoading(true);
        try {
            const data = await post('/api/auth/recover-request', { cedula });
            setPhoneHint(data.phoneHint ?? null);
            setCode('');
            setCooldown(RESEND_COOLDOWN_SECONDS);
            setStep(2);
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
        }
    };

    const confirmCode = (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        if (!isValidCode(code)) return setError('El código tiene 6 dígitos. Revisa el mensaje de WhatsApp.');
        setStep(3);
    };

    const savePassword = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        if (!passwordReady(password, confirm, cedula)) return setError('Tu contraseña todavía no cumple todos los requisitos.');
        setLoading(true);
        try {
            await post('/api/auth/recover-verify', { cedula, otp: code, newPassword: password });
            setStep(4);
        } catch (err) {
            const message = (err as Error).message;
            setError(message);
            if (isCodeError(message)) { setCode(''); setStep(2); }
        } finally {
            setLoading(false);
        }
    };

    const checks = passwordChecks(password, confirm, cedula);
    const inputClass = 'w-full py-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-slate-900 font-medium';

    return (
        <div className="min-h-screen flex font-sans bg-white">
            <div className="w-full lg:w-1/2 flex items-center justify-center p-6 sm:p-8 lg:p-16 bg-white">
                <div className="w-full max-w-md">
                    <a href="/login" className="inline-flex items-center text-slate-500 hover:text-emerald-700 mb-8 transition-colors text-sm font-medium">
                        <ChevronLeft className="w-4 h-4 mr-1" />
                        Volver a iniciar sesión
                    </a>

                    <span className="block text-xl font-bold tracking-widest uppercase text-slate-900 mb-6">SOMA</span>
                    <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">
                        {step === 4 ? '¡Listo!' : title}
                    </h1>
                    <p className="text-slate-600 mb-8">
                        {step === 4
                            ? 'Tu contraseña quedó guardada. Ya puedes entrar a SOMA.'
                            : 'Te enviaremos un código a tu WhatsApp registrado para que crees una contraseña nueva. Si es tu primera vez, no lo necesitas: entra con tu cédula como usuario y como contraseña.'}
                    </p>

                    {step !== 4 && (
                        <ol className="grid grid-cols-3 gap-2 mb-8" aria-label="Pasos">
                            {STEPS.map(({ n, label }) => (
                                <li key={n} className="flex flex-col gap-2" aria-current={step === n ? 'step' : undefined}>
                                    <span className={`h-1.5 rounded-full ${step >= n ? 'bg-emerald-600' : 'bg-slate-200'}`} />
                                    <span className={`text-xs sm:text-sm font-semibold ${step === n ? 'text-emerald-700' : step > n ? 'text-slate-700' : 'text-slate-400'}`}>
                                        {n}. {label}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    )}

                    {step === 1 && (
                        <form onSubmit={requestCode} className="space-y-6">
                            <label className="block space-y-2">
                                <span className="text-sm font-bold text-slate-700">Número de cédula</span>
                                <input
                                    inputMode="numeric" autoComplete="username" autoFocus
                                    value={cedula}
                                    onChange={(e) => setCedula(onlyDigits(e.target.value, 10))}
                                    className={`${inputClass} px-4 tracking-widest text-center text-lg`}
                                    placeholder="1712345678"
                                />
                            </label>
                            <ErrorBox message={error} />
                            <button type="submit" disabled={loading || cedula.length !== 10}
                                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                                {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : <>Enviar código a mi WhatsApp <MessageCircle className="w-5 h-5" /></>}
                            </button>
                        </form>
                    )}

                    {step === 2 && (
                        <form onSubmit={confirmCode} className="space-y-6">
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                                Enviamos un código de 6 dígitos al WhatsApp terminado en <strong>{maskedPhone(phoneHint)}</strong>. Puede tardar hasta un minuto en llegar.
                            </div>
                            <label className="block space-y-2">
                                <span className="text-sm font-bold text-slate-700">Código de WhatsApp</span>
                                <input
                                    inputMode="numeric" autoComplete="one-time-code" autoFocus
                                    value={code}
                                    onChange={(e) => setCode(onlyDigits(e.target.value, 6))}
                                    className={`${inputClass} px-4 tracking-[0.5em] text-center text-2xl font-bold`}
                                    placeholder="••••••"
                                />
                            </label>
                            <ErrorBox message={error} />
                            <button type="submit" disabled={!isValidCode(code)}
                                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                                Continuar <ArrowRight className="w-5 h-5" />
                            </button>
                            <div className="flex items-center justify-between text-sm">
                                <button type="button" onClick={() => { setError(''); setStep(1); }} className="font-semibold text-slate-600 hover:text-slate-900">
                                    Cambiar cédula
                                </button>
                                <button type="button" onClick={() => requestCode()} disabled={cooldown > 0 || loading}
                                    className="font-semibold text-emerald-700 hover:underline disabled:text-slate-400 disabled:no-underline">
                                    {cooldown > 0 ? `Reenviar código en ${cooldown} s` : 'Reenviar código'}
                                </button>
                            </div>
                        </form>
                    )}

                    {step === 3 && (
                        <form onSubmit={savePassword} className="space-y-5">
                            {(['password', 'confirm'] as const).map((field) => (
                                <label key={field} className="block space-y-2">
                                    <span className="text-sm font-bold text-slate-700">{field === 'password' ? 'Nueva contraseña' : 'Repite la contraseña'}</span>
                                    <div className="relative">
                                        <input
                                            type={showPassword ? 'text' : 'password'} autoComplete="new-password" autoFocus={field === 'password'}
                                            value={field === 'password' ? password : confirm}
                                            onChange={(e) => (field === 'password' ? setPassword : setConfirm)(e.target.value)}
                                            className={`${inputClass} pl-4 pr-12`}
                                            placeholder={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres`}
                                        />
                                        {field === 'password' && (
                                            <button type="button" onClick={() => setShowPassword((v) => !v)}
                                                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                                className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700">
                                                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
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
                            <ErrorBox message={error} />
                            <button type="submit" disabled={loading || !passwordReady(password, confirm, cedula)}
                                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                                {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : <>Guardar contraseña <ShieldCheck className="w-5 h-5" /></>}
                            </button>
                        </form>
                    )}

                    {step === 4 && (
                        <div className="space-y-6">
                            <div className="flex items-center gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                                    <Check className="h-6 w-6" />
                                </div>
                                <p className="text-emerald-900">
                                    Tu contraseña se cambió. Entra con tu cédula y la contraseña que acabas de crear.
                                </p>
                            </div>
                            <button type="button" onClick={() => router.push(`/login?cedula=${cedula}`)}
                                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2">
                                Iniciar sesión <ArrowRight className="w-5 h-5" />
                            </button>
                        </div>
                    )}
                </div>
            </div>

            <div className="hidden lg:flex w-1/2 bg-[#047857] items-center justify-center p-16 text-white">
                <div className="max-w-md space-y-8">
                    <h2 className="text-4xl font-extrabold leading-tight">Tu cuenta, protegida con tu WhatsApp.</h2>
                    <ol className="space-y-5">
                        {STEPS.map(({ n, label, icon: Icon }) => (
                            <li key={n} className="flex items-center gap-4">
                                <span className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${step === n ? 'bg-white text-emerald-700 border-white' : 'border-white/30 text-white'}`}>
                                    <Icon className="h-6 w-6" />
                                </span>
                                <span className="text-lg font-semibold">{label}</span>
                            </li>
                        ))}
                    </ol>
                    <p className="text-emerald-50">Nadie de SOMA te pedirá tu código ni tu contraseña. Si alguien lo hace, no los compartas.</p>
                </div>
            </div>
        </div>
    );
}

function ErrorBox({ message }: { message: string }) {
    if (!message) return null;
    return (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-medium text-red-700">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
            {message}
        </div>
    );
}
