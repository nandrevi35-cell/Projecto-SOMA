import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, X, CalendarClock, Receipt } from 'lucide-react';

interface FineExplanationModalProps {
    explanation: any;
    onClose: () => void;
    groupConfig: any;
}

const TYPE_LABEL: Record<string, string> = {
    fixed: 'Multa fija', percentage_fixed: 'Porcentual', daily_simple: 'Diaria', step_cumulative: 'Escalonada',
};

export default function FineExplanationModal({ explanation, onClose, groupConfig }: FineExplanationModalProps) {
    if (!explanation) return null;

    const cfg = explanation.config || groupConfig.fees || {};
    const fineType = cfg.fineType;
    const base = Number(explanation.amount) || 0;
    const days = explanation.daysOverdue || 0;
    const num = (v: any) => parseFloat(String(v ?? 0)) || 0;

    // Renglones del cálculo según el tipo de multa configurado.
    const rows: { desc: string; value: string }[] = [];
    if (fineType === 'fixed') {
        rows.push({ desc: 'Multa única establecida', value: `$${num(cfg.fineAmount).toFixed(2)}` });
    } else if (fineType === 'percentage_fixed') {
        const pct = num(cfg.finePercentage);
        rows.push({ desc: `${pct}% sobre $${base.toFixed(2)}`, value: `$${(base * pct / 100).toFixed(2)}` });
    } else if (fineType === 'daily_simple') {
        const pct = num(cfg.fineDailyPercentage);
        const perDay = base * pct / 100;
        rows.push({ desc: `${pct}% diario · $${perDay.toFixed(2)}/día`, value: '' });
        rows.push({ desc: `× ${days} ${days === 1 ? 'día' : 'días'} de atraso`, value: `$${(perDay * days).toFixed(2)}` });
    } else if (fineType === 'step_cumulative') {
        const iPct = num(cfg.fineInitialPercentage);
        const dPct = num(cfg.fineDailyPercentageStep);
        const extra = Math.max(0, days - 1);
        rows.push({ desc: `Inscripción de mora (${iPct}%)`, value: `$${(base * iPct / 100).toFixed(2)}` });
        rows.push({ desc: `${dPct}% × ${extra} ${extra === 1 ? 'día' : 'días'} extra`, value: `$${(base * dPct / 100 * extra).toFixed(2)}` });
    }

    return (
        <AnimatePresence>
            <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[100] flex items-center justify-center p-4" onClick={onClose}>
                <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: 16 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 26 }}
                    className="bg-white rounded-3xl shadow-2xl max-w-sm w-full overflow-hidden"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Cabecera */}
                    <div className="bg-gradient-to-br from-rose-500 to-rose-600 p-6 text-white relative">
                        <button onClick={onClose} className="absolute top-4 right-4 p-1.5 hover:bg-white/20 rounded-lg transition-colors">
                            <X className="w-5 h-5" />
                        </button>
                        <div className="flex items-center gap-2 text-rose-100 text-xs font-black uppercase tracking-widest mb-2">
                            <AlertTriangle className="w-4 h-4" /> Multa por mora
                        </div>
                        <p className="text-4xl font-black tabular-nums">${Number(explanation.fineAmount).toFixed(2)}</p>
                        <p className="text-rose-100 text-sm font-bold mt-1">{explanation.chargeType}</p>
                    </div>

                    {/* Contexto */}
                    <div className="grid grid-cols-2 divide-x divide-slate-100 border-b border-slate-100">
                        <div className="p-4 flex items-center gap-2.5">
                            <Receipt className="w-4 h-4 text-slate-400 shrink-0" />
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Base</p>
                                <p className="text-sm font-black text-slate-900 tabular-nums">${base.toFixed(2)}</p>
                            </div>
                        </div>
                        <div className="p-4 flex items-center gap-2.5">
                            <CalendarClock className="w-4 h-4 text-rose-400 shrink-0" />
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Atraso</p>
                                <p className="text-sm font-black text-rose-600 tabular-nums">{days} {days === 1 ? 'día' : 'días'}</p>
                            </div>
                        </div>
                    </div>

                    {/* Desglose */}
                    <div className="p-6">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-black uppercase tracking-widest text-slate-400">Cómo se calcula</span>
                            {fineType && <span className="text-[10px] bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full font-black uppercase tracking-tight">{TYPE_LABEL[fineType]}</span>}
                        </div>
                        <div className="space-y-2">
                            {rows.map((r, i) => (
                                <div key={i} className="flex justify-between items-baseline text-sm gap-3">
                                    <span className="text-slate-500 font-semibold">{r.desc}</span>
                                    {r.value && <span className="font-black text-slate-800 tabular-nums shrink-0">{r.value}</span>}
                                </div>
                            ))}
                        </div>
                        <div className="flex justify-between items-center mt-4 pt-4 border-t border-slate-100">
                            <span className="font-black text-slate-900 uppercase text-xs tracking-widest">Total multa</span>
                            <span className="text-2xl font-black text-rose-600 tabular-nums">${Number(explanation.fineAmount).toFixed(2)}</span>
                        </div>

                        <button onClick={onClose} className="w-full mt-6 py-3.5 bg-slate-900 text-white rounded-2xl font-black uppercase tracking-widest text-sm hover:bg-slate-800 transition-all active:scale-95">
                            Entendido
                        </button>
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>
    );
}
