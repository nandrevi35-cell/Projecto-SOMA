import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Smartphone, ArrowRight, Lock, Shield, CheckCircle, Loader2, AlertCircle } from 'lucide-react';

interface RecoverPasswordModalProps {
    isOpen: boolean;
    onClose: () => void;
}

export const RecoverPasswordModal = ({ isOpen, onClose }: RecoverPasswordModalProps) => {
    const [step, setStep] = useState<1 | 2>(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    // Form Data
    const [cedula, setCedula] = useState('');
    const [otp, setOtp] = useState('');
    const [newPassword, setNewPassword] = useState('');

    const handleRequestCode = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        try {
            const res = await fetch('/api/auth/recover-request', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cedula })
            });
            const data = await res.json();

            if (!res.ok || (data.error || data.message && !data.success)) {
                throw new Error(data.message || data.error || "Error al solicitar código");
            }

            // Success -> Move to step 2
            setStep(2);
        } catch (err: any) {
            setError(err.message || "Error al solicitar el código.");
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyAndChange = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        try {
            // Validate locally first
            if (otp.length < 4) throw new Error("Código inválido.");
            if (newPassword.length < 6) throw new Error("La contraseña es muy corta.");

            const res = await fetch('/api/auth/recover-verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cedula, otp, newPassword })
            });

            const data = await res.json();

            if (!res.ok || (data.error || data.message && !data.success)) {
                throw new Error(data.message || data.error || "Error al verificar código");
            }

            // Success -> Show success message, then close modal
            setStep(1);
            setCedula('');
            setOtp('');
            setNewPassword('');
            setLoading(false);

            // Brief delay to show success before closing
            onClose();
        } catch (err: any) {
            setError(err.message || "Error al verificar el código.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    {/* Backdrop */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
                    />

                    {/* Modal Card */}
                    <motion.div
                        initial={{ scale: 0.95, opacity: 0, y: 20 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.95, opacity: 0, y: 20 }}
                        className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden"
                    >
                        {/* Header Gradient */}
                        <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-emerald-400 to-emerald-600" />

                        <button
                            onClick={onClose}
                            className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                        >
                            <X className="w-5 h-5" />
                        </button>

                        <div className="p-8">
                            <div className="text-center mb-8">
                                <div className="w-16 h-16 bg-emerald-50 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-emerald-100">
                                    <Shield className="w-8 h-8 text-emerald-600" />
                                </div>
                                <h3 className="text-2xl font-bold text-slate-900 mb-2">Recuperar Acceso</h3>
                                <p className="text-slate-500 text-sm">
                                    {step === 1
                                        ? "Ingresa tu cédula para enviarte un código de seguridad a tu WhatsApp registrado."
                                        : "Hemos enviado un código a tu WhatsApp. Ingrésalo para crear tu nueva clave."}
                                </p>
                            </div>

                            {step === 1 ? (
                                /* STEP 1: REQUEST CODE */
                                <form onSubmit={handleRequestCode} className="space-y-6">
                                    <div className="space-y-2">
                                        <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">
                                            Cédula de Identidad
                                        </label>
                                        <input
                                            type="text"
                                            value={cedula}
                                            onChange={(e) => setCedula(e.target.value.replace(/\D/g, ''))}
                                            className="w-full px-4 py-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-slate-900 font-medium tracking-widest text-center text-lg"
                                            placeholder="0999999999"
                                            maxLength={10}
                                            required
                                        />
                                    </div>

                                    {error && (
                                        <div className="flex items-center gap-2 text-red-500 text-sm bg-red-50 p-3 rounded-lg border border-red-100">
                                            <AlertCircle className="w-4 h-4 shrink-0" />
                                            {error}
                                        </div>
                                    )}

                                    <button
                                        type="submit"
                                        disabled={loading || cedula.length < 10}
                                        className="w-full py-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold transition-all shadow-lg hover:shadow-slate-900/20 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : (
                                            <>
                                                Enviar Código <Smartphone className="w-5 h-5" />
                                            </>
                                        )}
                                    </button>
                                </form>
                            ) : (
                                /* STEP 2: VERIFY & CHANGE */
                                <form onSubmit={handleVerifyAndChange} className="space-y-6">
                                    <div className="space-y-2">
                                        <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">
                                            Código de WhatsApp
                                        </label>
                                        <input
                                            type="text"
                                            value={otp}
                                            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                                            className="w-full px-4 py-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-slate-900 font-bold tracking-[0.5em] text-center text-xl"
                                            placeholder="0000"
                                            maxLength={6}
                                            required
                                            autoFocus
                                        />
                                    </div>

                                    <div className="space-y-2">
                                        <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">
                                            Nueva Contraseña
                                        </label>
                                        <div className="relative">
                                            <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
                                            <input
                                                type="password"
                                                value={newPassword}
                                                onChange={(e) => setNewPassword(e.target.value)}
                                                className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-slate-900 font-medium"
                                                placeholder="••••••••"
                                                required
                                            />
                                        </div>
                                    </div>

                                    {error && (
                                        <div className="flex items-center gap-2 text-red-500 text-sm bg-red-50 p-3 rounded-lg border border-red-100">
                                            <AlertCircle className="w-4 h-4 shrink-0" />
                                            {error}
                                        </div>
                                    )}

                                    <button
                                        type="submit"
                                        disabled={loading}
                                        className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition-all shadow-lg hover:shadow-emerald-600/30 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : (
                                            <>
                                                Cambiar Contraseña <CheckCircle className="w-5 h-5" />
                                            </>
                                        )}
                                    </button>
                                </form>
                            )}
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};
