import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, TrendingUp, Bell, Zap, BarChart3, Users } from 'lucide-react';

const MockGroupForm = () => (
    <div className="bg-white p-4 rounded-xl shadow-lg border border-slate-100 max-w-xs mx-auto transform -rotate-2 hover:rotate-0 transition-transform duration-300">
        <div className="flex items-center gap-3 mb-3 border-b border-slate-50 pb-2">
            <div className="w-8 h-8 bg-emerald-100 rounded-lg flex items-center justify-center">
                <Shield className="w-4 h-4 text-emerald-600" />
            </div>
            <div>
                <div className="text-xs font-bold text-slate-800">Ahorro Familiar 2025</div>
                <div className="text-[10px] text-slate-500">Configuración Asistida</div>
            </div>
        </div>
        <div className="space-y-2">
            <div className="h-2 bg-slate-100 rounded w-3/4"></div>
            <div className="h-2 bg-slate-100 rounded w-1/2"></div>
        </div>
        <div className="mt-3 flex gap-2">
            <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-1 rounded">Reglas Definidas</span>
            <span className="text-[10px] bg-emerald-50 text-emerald-600 px-2 py-1 rounded">Admin</span>
        </div>
    </div>
);

const MockInviteCard = () => (
    <div className="bg-white p-4 rounded-xl shadow-lg border border-slate-100 max-w-xs mx-auto transform rotate-2 hover:rotate-0 transition-transform duration-300 mt-4">
        <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-400">JP</div>
            <div className="flex-1">
                <div className="text-xs font-bold text-slate-900">Miembro Registrado</div>
                <div className="text-[10px] text-slate-500">Juan Pérez - +593 99...</div>
            </div>
            <div className="bg-emerald-50 px-2 py-1 rounded text-[10px] text-emerald-700 font-bold">
                Activo
            </div>
        </div>
    </div>
);

const MockBotAction = () => (
    <div className="bg-white p-4 rounded-xl shadow-lg border border-slate-100 max-w-xs mx-auto transform rotate-1 hover:rotate-0 transition-transform duration-300">
        <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-600 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4 text-white" />
            </div>
            <div className="bg-emerald-50 rounded-lg rounded-tl-none p-3 text-xs text-slate-600">
                <p className="font-bold text-emerald-800 mb-1">SOMA Bot</p>
                Hola Juan, tu aporte de enero está pendiente. ¿Deseas pagar ahora?
            </div>
        </div>
    </div>
);

export const ContextualDashboard = () => {
    const [activities, setActivities] = useState([
        { name: "Juan Pérez", action: "Aporte Mensual", amount: "+$200", time: "2 min" },
        { name: "María Lopez", action: "Préstamo", amount: "-$500", time: "1h" },
        { name: "Carlos Ruiz", action: "Pago Cuota", amount: "+$150", time: "3h" },
    ]);

    const [showNotification, setShowNotification] = useState(false);

    useEffect(() => {
        const timer = setInterval(() => {
            setShowNotification(true);
            setTimeout(() => setShowNotification(false), 4000);

            setTimeout(() => {
                setActivities(prev => [{
                    name: "Sistema",
                    action: "Nuevo Pago",
                    amount: "+$250",
                    time: "Ahora"
                }, ...prev.slice(0, 2)]);
            }, 500);
        }, 8000);

        return () => clearInterval(timer);
    }, []);

    return (
        <div className="relative mx-auto max-w-[500px]">
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.8 }}
                className="bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-100"
            >
                {/* Header Dashboard */}
                <div className="bg-slate-900 p-6 text-white flex justify-between items-center">
                    <div className="flex gap-2">
                        <div className="w-3 h-3 rounded-full bg-red-400"></div>
                        <div className="w-3 h-3 rounded-full bg-yellow-400"></div>
                        <div className="w-3 h-3 rounded-full bg-emerald-400"></div>
                    </div>
                    <div className="text-xs font-mono text-slate-400">Panel de Administración</div>
                </div>

                <div className="p-6 bg-slate-50 min-h-[400px]">
                    {/* Balance Card */}
                    <div className="bg-gradient-to-br from-emerald-500 to-teal-600 rounded-2xl p-6 text-white mb-6 shadow-lg shadow-emerald-500/20">
                        <div className="text-emerald-100 text-xs font-bold uppercase tracking-wider mb-1">Balance del Grupo</div>
                        <div className="text-3xl font-bold mb-4">$12,450.00</div>
                        <div className="flex items-center gap-2 text-xs bg-white/20 w-fit px-2 py-1 rounded-full backdrop-blur-sm">
                            <TrendingUp className="w-3 h-3" /> +15% esta semana
                        </div>
                    </div>

                    {/* Activity List */}
                    <div>
                        <div className="flex justify-between items-end mb-4">
                            <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Últimos Movimientos</h4>
                            <button className="text-[10px] text-emerald-600 font-bold hover:underline">Ver todo</button>
                        </div>
                        <div className="space-y-3">
                            <AnimatePresence mode='popLayout'>
                                {activities.map((activity, i) => (
                                    <motion.div
                                        key={i}
                                        layout
                                        initial={{ opacity: 0, x: -20 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        className="bg-white p-3 rounded-xl border border-slate-100 shadow-sm flex items-center justify-between"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs ${i === 0 ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
                                                {activity.name.charAt(0)}
                                            </div>
                                            <div>
                                                <div className="text-xs font-bold text-slate-800">{activity.name}</div>
                                                <div className="text-[10px] text-slate-500">{activity.action}</div>
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <div className={`text-xs font-bold ${activity.amount.includes('+') ? 'text-emerald-600' : 'text-slate-600'}`}>{activity.amount}</div>
                                            <div className="text-[9px] text-slate-400">{activity.time}</div>
                                        </div>
                                    </motion.div>
                                ))}
                            </AnimatePresence>
                        </div>
                    </div>
                </div>

                {/* Floating Contextual Elements */}
                {!showNotification && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="absolute -right-12 top-24 hidden lg:block z-20 pointer-events-none"
                    >
                        <MockGroupForm />
                    </motion.div>
                )}

                {!showNotification && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="absolute -left-12 bottom-32 hidden lg:block z-20 pointer-events-none"
                    >
                        <MockBotAction />
                    </motion.div>
                )}

                {!showNotification && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="absolute -right-8 bottom-12 hidden lg:block z-20 pointer-events-none"
                    >
                        <MockInviteCard />
                    </motion.div>
                )}

                {/* Notification Toast */}
                <AnimatePresence>
                    {showNotification && (
                        <motion.div
                            initial={{ y: -20, opacity: 0, scale: 0.9 }}
                            animate={{ y: 0, opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.9 }}
                            className="absolute top-4 right-4 z-30 bg-white/95 backdrop-blur-sm p-3 rounded-xl shadow-xl border border-emerald-100 flex items-center gap-3 w-64"
                        >
                            <div className="bg-emerald-100 p-2 rounded-lg shrink-0">
                                <Bell className="w-4 h-4 text-emerald-600" />
                            </div>
                            <div>
                                <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Notificación en Tiempo Real</p>
                                <p className="text-sm text-slate-800 font-semibold leading-tight">Pago de $250.00 recibido</p>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </motion.div>
        </div>
    );
};
