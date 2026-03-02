import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertCircle, Clock, PiggyBank, Wallet, Calendar, Info } from 'lucide-react';
import { UserCharge, ChargeStatus } from '@/app/(user)/groups/[slug]/pagos/useUserPaymentLogic';

interface ChargesListProps {
    selectedPeriod: string | null;
    charges: UserCharge[];
    currentTime: Date;
    getStatus: (c: UserCharge) => ChargeStatus;
    calculateFine: (amount: number, dueDate: string, type: string) => number;
    onViewFine: (charge: UserCharge, fineAmount: number, daysOverdue: number) => void;
    groupConfig: any;
}

export default function ChargesList({
    selectedPeriod,
    charges,
    currentTime,
    getStatus,
    calculateFine,
    onViewFine,
    groupConfig
}: ChargesListProps) {

    return (
        <AnimatePresence mode="wait">
            {selectedPeriod && (
                <motion.div
                    key={selectedPeriod}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    transition={{ duration: 0.3, ease: "easeOut" }}
                    className="space-y-6"
                >
                    <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden">
                        <div className="bg-slate-50/80 px-8 py-6 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="font-black text-slate-900 uppercase text-lg tracking-tight">
                                    {new Date(parseInt(selectedPeriod.split('-')[0]), parseInt(selectedPeriod.split('-')[1]) - 1).toLocaleString('es-ES', { month: 'long', year: 'numeric' })}
                                </h3>
                                <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mt-0.5">Detalle del periodo</p>
                            </div>
                            <div className="flex items-center gap-4">
                                {(charges.length > 0 && charges.every(c => c.status === 'paid')) ? (
                                    <div className="flex items-center gap-1.5 bg-emerald-100 text-emerald-800 border border-emerald-200 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider">
                                        <CheckCircle2 className="w-3 h-3" /> Pagado Completado
                                    </div>
                                ) : (charges.some(c => getStatus(c) === 'overdue')) ? (
                                    <div className="flex items-center gap-1.5 bg-rose-100 text-rose-800 border border-rose-200 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider animate-pulse">
                                        <AlertCircle className="w-3 h-3" /> Pendiente con Mora
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-1.5 bg-amber-100 text-amber-800 border border-amber-200 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider">
                                        <Clock className="w-3 h-3" /> Pendiente
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="divide-y divide-slate-50">
                            {charges.length === 0 ? (
                                <div className="p-12 text-center text-slate-400 font-bold italic">
                                    No hay cargos registrados para este periodo.
                                </div>
                            ) : (
                                charges.map((charge) => {
                                    const status = getStatus(charge);
                                    const amount = parseFloat(charge.amount);
                                    const fineAmount = status === 'overdue' ? calculateFine(amount, charge.due_date, charge.type) : 0;

                                    const now = new Date(currentTime.getFullYear(), currentTime.getMonth(), currentTime.getDate());
                                    const due = new Date(new Date(charge.due_date).getFullYear(), new Date(charge.due_date).getMonth(), new Date(charge.due_date).getDate());
                                    const diffTime = now.getTime() - due.getTime();
                                    const daysOverdue = Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));

                                    return (
                                        <div key={charge.id} className="p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 hover:bg-slate-50/30 transition-colors group">
                                            <div className="flex items-center gap-5">
                                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm transition-transform group-hover:scale-110 ${charge.type === 'fee' ? 'bg-emerald-50 text-emerald-700' :
                                                    charge.type === 'agasajo' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-50 text-slate-700'
                                                    }`}>
                                                    {charge.type === 'fee' ? <PiggyBank className="w-7 h-7" /> :
                                                        charge.type === 'agasajo' ? <Wallet className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
                                                </div>
                                                <div>
                                                    <p className="text-base font-black text-slate-900 leading-none mb-1.5">
                                                        {charge.type === 'fee' ? 'Cuota Mensual' :
                                                            charge.type === 'agasajo' ? 'Aporte Agasajo' : 'Gasto Administrativo'}
                                                    </p>
                                                    <div className="flex items-center gap-2 text-xs text-slate-400 font-bold uppercase tracking-wide">
                                                        <Calendar className="w-3 h-3" />
                                                        Vence el {new Date(charge.due_date).toLocaleDateString()}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-6 md:gap-12 justify-between md:justify-end">
                                                <div className="text-right">
                                                    <p className="text-2xl font-black text-slate-900">${amount.toFixed(2)}</p>
                                                    {fineAmount > 0 && (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onViewFine(charge, fineAmount, daysOverdue);
                                                            }}
                                                            className="text-xs font-black text-rose-600 uppercase tracking-tight flex items-center gap-1 justify-end hover:scale-105 transition-transform"
                                                        >
                                                            <Info className="w-3 h-3" /> + ${fineAmount.toFixed(2)} multa mora
                                                        </button>
                                                    )}
                                                </div>

                                                <div className="flex items-center">
                                                    {charge.status === 'paid' ? (
                                                        <div className="flex items-center gap-2 text-emerald-600 bg-emerald-50 px-5 py-2 rounded-2xl border border-emerald-100 shadow-sm shadow-emerald-100">
                                                            <CheckCircle2 className="w-5 h-5" />
                                                            <span className="text-xs font-black uppercase tracking-widest">Pagado</span>
                                                        </div>
                                                    ) : status === 'overdue' ? (
                                                        <div className="flex items-center gap-2 text-rose-600 bg-rose-50 px-5 py-2 rounded-2xl border border-rose-100 shadow-sm shadow-rose-100">
                                                            <AlertCircle className="w-5 h-5" />
                                                            <span className="text-xs font-black uppercase tracking-widest text-center">En Mora</span>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center gap-2 text-amber-600 bg-amber-50 px-5 py-2 rounded-2xl border border-amber-100 shadow-sm shadow-amber-100">
                                                            <Clock className="w-5 h-5" />
                                                            <span className="text-xs font-black uppercase tracking-widest">Pendiente</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
