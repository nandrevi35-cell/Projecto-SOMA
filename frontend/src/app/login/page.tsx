"use client";

import React, { useState, useEffect, Suspense } from 'react';
import { motion } from 'framer-motion';
import { User, Lock, ArrowRight, AlertCircle, Loader2, Shield, ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { storedUserFrom } from '@/lib/loginResponse';

const SESSION_END_MESSAGES: Record<string, string> = {
    timeout: 'Tu sesión se cerró por inactividad. Vuelve a ingresar.',
    replaced: 'Tu sesión se cerró porque se inició sesión en otro dispositivo.',
    expired: 'Tu sesión expiró. Vuelve a ingresar para continuar.',
    session: 'Tu sesión no es válida. Vuelve a ingresar.',
    invalid: 'Tu sesión no es válida. Vuelve a ingresar.',
};

export default function LoginPage() {
    return (
        <Suspense fallback={null}>
            <LoginPageInner />
        </Suspense>
    );
}

function LoginPageInner() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [formData, setFormData] = useState({
        // Al volver de /activar la cédula llega prellenada.
        identifier: (searchParams.get('cedula') || '').replace(/\D/g, '').slice(0, 10),
        password: ''
    });
    const [error, setError] = useState('');

    useEffect(() => {
        const reason = searchParams.get('reason');
        if (reason && SESSION_END_MESSAGES[reason]) {
            setError(SESSION_END_MESSAGES[reason]);
        }
    }, [searchParams]);
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    // Segundo factor del administrador: tras la contraseña, el código que llega por WhatsApp.
    const [challenge, setChallenge] = useState<{ id: string; phoneHint: string } | null>(null);
    const [code, setCode] = useState('');

    const handleVerify = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!challenge) return;
        setError('');
        setLoading(true);
        try {
            const res = await fetch('/api/auth/login/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ challengeId: challenge.id, code }),
            });
            const data = await res.json();
            if (data.success) {
                localStorage.removeItem('soma_user');
                router.push('/admin');
            } else {
                const message = Array.isArray(data.message) ? 'El código tiene 6 dígitos.' : data.message;
                setError(message || 'Código incorrecto.');
            }
        } catch {
            setError('Error de conexión con el servidor');
        } finally {
            setLoading(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData)
            });

            const data = await res.json();

            if (data.success) {
                // Save user info for dashboard usage
                const stored = storedUserFrom(data.user);
                if (stored) localStorage.setItem('soma_user', JSON.stringify(stored));
                else localStorage.removeItem('soma_user');

                if (data.role === 'admin') {
                    router.push('/admin');
                } else {
                    router.push('/dashboard');
                }
            } else if (data.secondFactor && data.challengeId) {
                setChallenge({ id: data.challengeId, phoneHint: data.phoneHint || '' });
                setCode('');
                setFormData({ ...formData, password: '' });
            } else if (data.code === 'ACTIVATION_REQUIRED') {
                // Cuenta pendiente de activar: se crea la contraseña con un código por WhatsApp.
                router.push(`/activar?cedula=${encodeURIComponent(formData.identifier)}`);
            } else {
                setError(data.message || 'Error al iniciar sesión');
            }
        } catch (err) {
            setError('Error de conexión con el servidor');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex font-sans bg-white">
            {/* LEFT SIDE: Login Form (Matches Registration Form Side) */}
            <div className="w-full lg:w-1/2 flex items-center justify-center p-8 lg:p-16 bg-white animate-fade-in relative z-10">
                <div className="w-full max-w-md">

                    <a href="/" className="inline-flex items-center text-slate-400 hover:text-emerald-600 mb-8 transition-colors text-sm font-medium">
                        <ChevronLeft className="w-4 h-4 mr-1" />
                        Volver al Inicio
                    </a>

                    <div className="mb-8">
                        <div className="flex items-center gap-3 mb-6">
                            <span className="text-xl font-bold tracking-widest uppercase text-slate-900">SOMA</span>
                        </div>
                        <h2 className="text-4xl font-extrabold text-slate-900 tracking-tight mb-3">Bienvenido</h2>
                        <p className="text-slate-500">Ingresa tus credenciales para acceder a tu cuenta.</p>
                    </div>

                    {challenge ? (
                    <form onSubmit={handleVerify} className="space-y-6">
                        <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-sm font-medium text-emerald-900">
                            Te enviamos un código de 6 dígitos al WhatsApp de administración{challenge.phoneHint ? ` (termina en ${challenge.phoneHint})` : ''}. Vence en 5 minutos.
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="admin-code" className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">
                                Código de WhatsApp
                            </label>
                            <input
                                id="admin-code"
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                autoFocus
                                required
                                maxLength={6}
                                value={code}
                                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                className="w-full px-4 py-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-slate-900 text-center text-2xl font-bold tracking-[0.5em]"
                                placeholder="••••••"
                            />
                        </div>

                        {error && (
                            <div className="bg-red-50 text-red-700 p-4 rounded-xl text-sm font-medium flex items-center gap-3 border border-red-100">
                                <AlertCircle className="w-5 h-5 shrink-0 text-red-500" />
                                {error}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading || code.length !== 6}
                            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                        >
                            {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : 'Entrar'}
                        </button>
                        <button
                            type="button"
                            onClick={() => { setChallenge(null); setCode(''); setError(''); }}
                            className="w-full min-h-11 text-sm font-semibold text-slate-600 hover:text-slate-900"
                        >
                            Volver a la contraseña
                        </button>
                    </form>
                    ) : (
                    <form onSubmit={handleSubmit} className="space-y-6">
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">
                                Usuario o Cédula
                            </label>
                            <div className="relative group">
                                <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                                <input
                                    type="text"
                                    required
                                    value={formData.identifier}
                                    onChange={(e) => {
                                        // Cédula (dígitos) o usuario de administración: solo letras y
                                        // números. Antes solo aceptaba dígitos o un prefijo del usuario
                                        // del admin, que quedaba escrito en el código del navegador.
                                        setFormData({ ...formData, identifier: e.target.value.replace(/[^A-Za-z0-9]/g, '') });
                                    }}
                                    className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium"
                                    placeholder="Tu número de cédula"
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <div className="flex justify-between items-center ml-1">
                                <label className="text-xs font-bold text-slate-700 tracking-wider uppercase">
                                    Contraseña
                                </label>
                                <a
                                    href={`/activar?modo=recuperar${/^\d{10}$/.test(formData.identifier) ? `&cedula=${formData.identifier}` : ''}`}
                                    className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 hover:underline"
                                >
                                    ¿Olvidaste tu contraseña?
                                </a>
                            </div>
                            <div className="relative group">
                                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                                <input
                                    type={showPassword ? "text" : "password"}
                                    required
                                    value={formData.password}
                                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                    className="w-full pl-12 pr-12 py-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium"
                                    placeholder="••••••••"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                                >
                                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                                </button>
                            </div>
                        </div>

                        {error && (
                            <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                className="bg-red-50 text-red-700 p-4 rounded-xl text-sm font-medium flex items-center gap-3 border border-red-100"
                            >
                                <AlertCircle className="w-5 h-5 shrink-0 text-red-500" />
                                {error}
                            </motion.div>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-all shadow-lg hover:shadow-emerald-600/30 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed group"
                        >
                            {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : (
                                <>
                                    Iniciar Sesión
                                    <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                                </>
                            )}
                        </button>
                    </form>
                    )}

                    <div className="mt-8 text-center">
                        <p className="text-slate-600 text-sm mb-2">
                            ¿Primera vez en SOMA? <a href="/activar" className="text-emerald-600 font-bold hover:underline">Activa tu cuenta</a>
                        </p>
                        <p className="text-slate-500 text-sm">
                            ¿No tienes cuenta? <a href="/registro" className="text-emerald-600 font-bold hover:underline">Regístrate aquí</a>
                        </p>
                        <a href="/descargar" className="mt-5 inline-flex rounded-xl border border-emerald-200 px-5 py-3 text-sm font-bold text-emerald-700 transition hover:bg-emerald-50">Instalar SOMA en tu celular</a>
                    </div>
                </div>
            </div>

            {/* RIGHT SIDE: Visual Panel (Matches Registration Visual Side) */}
            <div className="hidden lg:flex w-1/2 bg-[#047857] relative overflow-hidden items-center justify-center p-16 text-white text-center">
                {/* Background Pattern */}
                <div className="absolute inset-0 opacity-10 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')]"></div>

                {/* Visual Content */}
                <div className="relative z-10 max-w-md space-y-8">
                    <motion.div
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ delay: 0.2 }}
                        className="w-24 h-24 bg-white/10 rounded-3xl flex items-center justify-center mx-auto backdrop-blur-sm border border-white/20"
                    >
                        <Shield className="w-12 h-12 text-white" />
                    </motion.div>

                    <motion.h1
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.4 }}
                        className="text-5xl font-extrabold leading-tight tracking-tight"
                    >
                        Accede a tu banca digital.
                    </motion.h1>

                    <motion.p
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.6 }}
                        className="text-emerald-100 text-lg leading-relaxed max-w-sm mx-auto"
                    >
                        Tus finanzas seguras, transparentes y siempre disponibles. Únete a la revolución financiera comunitaria.
                    </motion.p>

                    {/* Security Badge */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 0.8 }}
                        className="inline-flex items-center gap-3 bg-emerald-800/30 px-6 py-3 rounded-2xl backdrop-blur-md border border-emerald-500/30"
                    >
                        <Shield className="w-5 h-5 text-emerald-300" />
                        <div className="text-left">
                            <div className="text-xs font-bold text-emerald-200">DATOS PROTEGIDOS</div>
                            <div className="text-[10px] text-emerald-100/70">Encriptación de grado bancario</div>
                        </div>
                    </motion.div>
                </div>
            </div>

        </div>
    );
}
