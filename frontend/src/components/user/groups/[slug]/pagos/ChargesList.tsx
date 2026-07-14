import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertCircle, Clock, PiggyBank, Wallet, Calendar, Info, CircleDashed, Gift, Landmark, Sparkles } from 'lucide-react';
import { EnrichedCharge, CONCEPTS, ConceptKey, LiveStatus, fmtMoney2 } from '@/lib/memberFinance';

interface ChargesListProps {
    selectedPeriod: string | null;
    charges: EnrichedCharge[];
    onViewFine: (charge: EnrichedCharge) => void;
}

const ICON_BY_CONCEPT: Partial<Record<ConceptKey, any>> = {
    fee: PiggyBank, agasajo: Gift, admin: Landmark, fine: AlertCircle, extra: Sparkles,
};

const STATUS: Record<LiveStatus, { chip: string; label: string; Icon: any }> = {
    paid: { chip: 'text-emerald-600 bg-emerald-50 border-emerald-100', label: 'Pagado', Icon: CheckCircle2 },
    partial: { chip: 'text-amber-600 bg-amber-50 border-amber-100', label: 'Parcial', Icon: CircleDashed },
    overdue: { chip: 'text-rose-600 bg-rose-50 border-rose-100', label: 'En mora', Icon: AlertCircle },
    pending: { chip: 'text-slate-600 bg-slate-50 border-slate-100', label: 'Pendiente', Icon: Clock },
};

export default function ChargesList({ selectedPeriod, charges, onViewFine }: ChargesListProps) {
    if (!selectedPeriod) return null;

    const allPaid = charges.length > 0 && charges.every((c) => c.liveStatus === 'paid');
    const anyOverdue = charges.some((c) => c.liveStatus === 'overdue');

    return (
        <AnimatePresence mode="wait">
            <motion.div
                key={selectedPeriod}
                initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
                className="space-y-6"
            >
                <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden">
                    <div className="bg-slate-50/80 px-6 md:px-8 py-6 border-b border-slate-100 flex items-center justify-between gap-3">
                        <div>
                            <h3 className="font-black text-slate-900 uppercase text-lg tracking-tight">
                                {new Date(parseInt(selectedPeriod.split('-')[0]), parseInt(selectedPeriod.split('-')[1]) - 1).toLocaleString('es-ES', { month: 'long', year: 'numeric' })}
                            </h3>
                            <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mt-0.5">Detalle del periodo</p>
                        </div>
                        {allPaid ? (
                            <span className="flex items-center gap-1.5 bg-emerald-100 text-emerald-800 border border-emerald-200 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider">
                                <CheckCircle2 className="w-3 h-3" /> Completado
                            </span>
                        ) : anyOverdue ? (
                            <span className="flex items-center gap-1.5 bg-rose-100 text-rose-800 border border-rose-200 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider">
                                <AlertCircle className="w-3 h-3" /> Pendiente con mora
                            </span>
                        ) : (
                            <span className="flex items-center gap-1.5 bg-amber-100 text-amber-800 border border-amber-200 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider">
                                <Clock className="w-3 h-3" /> Pendiente
                            </span>
                        )}
                    </div>

                    <div className="divide-y divide-slate-50">
                        {charges.length === 0 ? (
                            <div className="p-12 text-center text-slate-400 font-bold italic">No hay cargos registrados para este periodo.</div>
                        ) : (
                            charges.map((charge) => {
                                const meta = CONCEPTS[charge.conceptKey];
                                const Icon = ICON_BY_CONCEPT[charge.conceptKey] || Wallet;
                                const st = STATUS[charge.liveStatus];
                                return (
                                    <div key={charge.id} className="p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5 hover:bg-slate-50/30 transition-colors">
                                        <div className="flex items-center gap-4 md:gap-5">
                                            <div className="w-13 h-13 md:w-14 md:h-14 rounded-2xl flex items-center justify-center shrink-0 p-3.5"
                                                style={{ background: `${meta.color}14`, color: meta.color }}>
                                                <Icon className="w-full h-full" />
                                            </div>
                                            <div>
                                                <p className="text-base font-black text-slate-900 leading-none mb-1.5">{meta.label}</p>
                                                <div className="flex items-center gap-2 text-xs text-slate-400 font-bold uppercase tracking-wide">
                                                    <Calendar className="w-3 h-3" />
                                                    Vence el {new Date(charge.due_date).toLocaleDateString()}
                                                    {charge.liveStatus === 'overdue' && charge.daysOverdue > 0 && (
                                                        <span className="text-rose-500 normal-case tracking-normal">· {charge.daysOverdue} días de mora</span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-5 md:gap-10 justify-between md:justify-end">
                                            <div className="text-right">
                                                <p className="text-2xl font-black text-slate-900 tabular-nums">{fmtMoney2(charge.amountNum)}</p>
                                                {charge.liveStatus === 'partial' && (
                                                    <p className="text-xs font-black text-amber-600">
                                                        abonado {fmtMoney2(charge.paidNum)} · falta {fmtMoney2(charge.pendingBase)}
                                                    </p>
                                                )}
                                                {charge.fine > 0 && (
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); onViewFine(charge); }}
                                                        className="text-xs font-black text-rose-600 uppercase tracking-tight flex items-center gap-1 justify-end hover:scale-105 transition-transform"
                                                    >
                                                        <Info className="w-3 h-3" /> + {fmtMoney2(charge.fine)} multa mora
                                                    </button>
                                                )}
                                            </div>

                                            <span className={`flex items-center gap-2 px-5 py-2 rounded-2xl border shadow-sm ${st.chip}`}>
                                                <st.Icon className="w-5 h-5" />
                                                <span className="text-xs font-black uppercase tracking-widest">{st.label}</span>
                                            </span>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            </motion.div>
        </AnimatePresence>
    );
}
