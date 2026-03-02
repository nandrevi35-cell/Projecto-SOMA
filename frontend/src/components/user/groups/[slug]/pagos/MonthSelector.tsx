import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { RefObject } from 'react';

interface MonthSelectorProps {
    periods: string[];
    selectedPeriod: string | null;
    onSelect: (period: string) => void;
    onPrev: () => void;
    onNext: () => void;
    scrollRef: RefObject<HTMLDivElement | null>;
}

export default function MonthSelector({ periods, selectedPeriod, onSelect, onPrev, onNext, scrollRef }: MonthSelectorProps) {
    return (
        <div className="mb-8 overflow-hidden">
            <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-black text-slate-900 flex items-center gap-2 px-1 uppercase tracking-tight">
                    <Calendar className="w-5 h-5 text-emerald-600" />
                    Navegar por Mes
                </h2>
                <div className="flex items-center gap-2">
                    <button
                        onClick={onPrev}
                        disabled={periods.indexOf(selectedPeriod || '') === 0}
                        className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center hover:bg-slate-50 disabled:opacity-30 transition-all text-slate-600 shadow-sm"
                    >
                        <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                        onClick={onNext}
                        disabled={periods.indexOf(selectedPeriod || '') === periods.length - 1}
                        className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center hover:bg-slate-50 disabled:opacity-30 transition-all text-slate-600 shadow-sm"
                    >
                        <ChevronRight className="w-5 h-5" />
                    </button>
                </div>
            </div>

            <div
                ref={scrollRef}
                className="flex overflow-x-auto gap-3 pb-4 no-scrollbar scroll-smooth px-1"
            >
                {periods.map((period) => {
                    const [year, month] = period.split('-');
                    const monthName = new Date(parseInt(year), parseInt(month) - 1).toLocaleString('es-ES', { month: 'short' });
                    const isActive = selectedPeriod === period;

                    return (
                        <button
                            key={period}
                            onClick={() => onSelect(period)}
                            className={`flex flex-col items-center justify-center min-w-[80px] h-20 rounded-2xl border-2 transition-all duration-300 ${isActive
                                ? 'bg-emerald-600 border-emerald-600 text-white shadow-lg shadow-emerald-200 scale-105'
                                : 'bg-white border-slate-100 text-slate-400 hover:border-emerald-200 hover:text-emerald-600'
                                }`}
                        >
                            <span className="text-[10px] font-black uppercase tracking-widest opacity-60 leading-none mb-1">{year}</span>
                            <span className="text-lg font-black uppercase leading-none">{monthName}</span>
                        </button>
                    );
                })}
            </div>
            <style jsx>{`
                .no-scrollbar::-webkit-scrollbar {
                    display: none;
                }
                .no-scrollbar {
                    -ms-overflow-style: none;
                    scrollbar-width: none;
                }
            `}</style>
        </div>
    );
}
