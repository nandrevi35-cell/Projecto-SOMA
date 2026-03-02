import { motion } from 'framer-motion';
import { PiggyBank, Wallet, Calendar, CheckCircle2, Info, Clock } from 'lucide-react';
import { UserCharge } from '@/app/(user)/groups/[slug]/pagos/useUserPaymentLogic';

interface StatsCardsProps {
    totalAhorrado: number;
    pendientePago: number;
    nextDue?: UserCharge;
    getStatus: (c: UserCharge) => string;
}

export default function StatsCards({ totalAhorrado, pendientePago, nextDue, getStatus }: StatsCardsProps) {
    return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
            <motion.div
                initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden group"
            >
                <div className="absolute top-0 right-0 p-3 opacity-10 transition-opacity group-hover:opacity-20">
                    <PiggyBank className="w-20 h-20" />
                </div>
                <div className="relative z-10">
                    <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1">Ahorro Total</p>
                    <h3 className="text-3xl font-black text-slate-900">${totalAhorrado.toFixed(2)}</h3>
                    <p className="text-xs text-slate-400 mt-2 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        Solo cuotas pagadas
                    </p>
                </div>
            </motion.div>

            <motion.div
                initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden group"
            >
                <div className="absolute top-0 right-0 p-3 opacity-10 transition-opacity group-hover:opacity-20">
                    <Wallet className="w-20 h-20" />
                </div>
                <div className="relative z-10">
                    <p className="text-[10px] font-black text-amber-600 uppercase tracking-widest mb-1">Pendiente de Pago</p>
                    <h3 className="text-3xl font-black text-slate-900">${pendientePago.toFixed(2)}</h3>
                    <p className="text-xs text-slate-400 mt-2 font-bold flex items-center gap-1">
                        <Info className="w-3 h-3 text-amber-500" />
                        Incluye multas por mora
                    </p>
                </div>
            </motion.div>

            <motion.div
                initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden group"
            >
                <div className="absolute top-0 right-0 p-3 opacity-10 transition-opacity group-hover:opacity-20">
                    <Calendar className="w-20 h-20" />
                </div>
                <div className="relative z-10">
                    <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-1">Próximo Vencimiento</p>
                    <h3 className="text-3xl font-black text-slate-900">
                        {nextDue ? new Date(nextDue.due_date).toLocaleDateString() : 'N/A'}
                    </h3>
                    <p className="text-xs text-slate-400 mt-2 font-bold flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {nextDue ? (getStatus(nextDue) === 'overdue' ? '¡Fecha vencida!' : 'Próximo pago') : 'Sin pagos pendientes'}
                    </p>
                </div>
            </motion.div>
        </div>
    );
}
