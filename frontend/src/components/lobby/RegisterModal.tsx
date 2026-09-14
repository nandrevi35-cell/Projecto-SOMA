import { motion, AnimatePresence } from 'framer-motion';
import { Smartphone, ArrowRight, X } from 'lucide-react';
import React from 'react';
import { toast } from 'sonner';

interface RegisterModalProps {
    show: boolean;
    onClose: () => void;
}

export const RegisterModal = ({ show, onClose }: RegisterModalProps) => (
    <AnimatePresence>
        {show && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                    className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
                />
                <motion.div
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    className="relative bg-white rounded-3xl shadow-2xl p-8 max-w-md w-full overflow-hidden"
                >
                    <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-emerald-400 to-emerald-600" />
                    <button
                        onClick={onClose}
                        className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"
                    >
                        <X className="w-6 h-6" />
                    </button>

                    <div className="mb-8 text-center">
                        <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-4 text-emerald-600">
                            <Smartphone className="w-8 h-8" />
                        </div>
                        <h3 className="text-2xl font-bold text-slate-900">Activa tu Cuenta</h3>
                        <p className="text-slate-500 mt-2 text-sm">Ingresa tu número de celular para verificar si tu administrador te ha registrado.</p>
                    </div>

                    <form onSubmit={(e) => { e.preventDefault(); toast.info('La verificación de este número todavía no está disponible.'); }} className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">Número de Celular</label>
                            <div className="relative">
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold">+593</span>
                                <input
                                    type="tel"
                                    placeholder="99 123 4567"
                                    className="w-full pl-16 pr-4 py-3 rounded-xl border border-slate-200 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 outline-none transition-all font-medium text-slate-900"
                                />
                            </div>
                        </div>
                        <button
                            type="submit"
                            className="w-full bg-slate-900 text-white py-4 rounded-xl font-bold hover:bg-slate-800 transition-all shadow-lg hover:shadow-slate-900/20 flex items-center justify-center gap-2 group"
                        >
                            Verificar Número
                            <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                        </button>
                    </form>

                    <div className="mt-6 text-center">
                        <p className="text-xs text-slate-400">
                            ¿No tienes cuenta? <a href="https://wa.me/593979400335" target="_blank" className="text-emerald-600 font-bold hover:underline">Contacta a tu administrador</a>
                        </p>
                    </div>
                </motion.div>
            </div>
        )}
    </AnimatePresence>
);
