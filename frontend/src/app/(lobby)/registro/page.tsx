"use client";

import React from 'react';
import { RegistrationForm } from '@/components/lobby/RegistrationForm';
import { Shield, ChevronLeft } from 'lucide-react';
import { motion } from 'framer-motion';

export default function RegistroPage() {
    return (
        <div className="min-h-screen flex font-sans bg-white">

            {/* LEFT SIDE: Form */}
            <div className="w-full lg:w-1/2 flex items-center justify-center p-8 lg:p-16 bg-white overflow-y-auto">
                <div className="w-full max-w-lg">
                    <a href="/" className="inline-flex items-center text-slate-400 hover:text-emerald-600 mb-8 transition-colors text-sm font-medium">
                        <ChevronLeft className="w-4 h-4 mr-1" />
                        Volver al Inicio
                    </a>

                    <div className="mb-8">
                        <div className="flex items-center gap-3 mb-6">
                            <span className="text-xl font-bold tracking-widest uppercase text-slate-900">SOMA</span>
                        </div>
                        <h2 className="text-4xl font-extrabold text-slate-900 tracking-tight mb-3">Crear Cuenta</h2>
                        <p className="text-slate-500">Tus finanzas claras empiezan aquí. Únete a <span className="font-bold text-emerald-600">SOMA</span> hoy mismo.</p>
                    </div>

                    <RegistrationForm />
                </div>
            </div>

            {/* RIGHT SIDE: Visual */}
            <div className="hidden lg:flex w-1/2 bg-[#047857] relative overflow-hidden items-center justify-center p-16 text-center text-white">
                {/* Background Pattern */}
                <div className="absolute inset-0 opacity-10 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] mix-blend-overlay"></div>

                {/* Light Glows */}
                <div className="absolute top-0 right-0 w-96 h-96 bg-white/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2"></div>
                <div className="absolute bottom-0 left-0 w-96 h-96 bg-emerald-900/20 rounded-full blur-3xl translate-y-1/2 -translate-x-1/2"></div>

                <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.2, duration: 0.5 }}
                    className="relative z-10 flex flex-col items-center max-w-md"
                >
                    <div className="w-20 h-20 bg-white/10 backdrop-blur-sm border border-white/20 rounded-2xl flex items-center justify-center mb-8 shadow-xl">
                        <Shield className="w-10 h-10 text-white" strokeWidth={1.5} />
                    </div>

                    <h2 className="text-4xl md:text-5xl font-bold mb-6 leading-tight tracking-tight shadow-black/5 drop-shadow-sm">
                        Empieza a <br />
                        <span className="text-emerald-100">construir confianza.</span>
                    </h2>

                    <p className="text-emerald-50 text-lg leading-relaxed mb-10 font-light opacity-90">
                        La herramienta definitiva para formalizar tu caja de ahorro. Transparencia total, seguridad bancaria y cero confusiones.
                    </p>

                    {/* Security Badge */}
                    <div className="flex items-center gap-4 bg-white/10 backdrop-blur-md px-6 py-4 rounded-xl border border-white/20 shadow-lg">
                        <div className="bg-white rounded-full p-2">
                            <Shield className="w-5 h-5 text-emerald-600" strokeWidth={2} />
                        </div>
                        <div className="text-left">
                            <strong className="block text-white text-sm font-bold">Datos 100% Seguros</strong>
                            <span className="text-emerald-100 text-xs opacity-80">Encriptación de grado bancario.</span>
                        </div>
                    </div>
                </motion.div>
            </div>
        </div>
    );
}
