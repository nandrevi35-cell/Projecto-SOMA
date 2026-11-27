"use client";

import { useRef } from 'react';
import { ArrowRight, CheckCircle2, CircleAlert, Compass, PartyPopper } from 'lucide-react';
import type { CycleView, NextStep } from '@/lib/annualCycle';

export interface JourneyStep { view: CycleView; title: string; short?: string; caption: string; done: boolean }

const toneStyles: Record<NextStep['tone'], { box: string; icon: typeof Compass; button: string }> = {
    info: { box: 'border-sky-200 bg-sky-50 text-sky-950', icon: Compass, button: 'bg-sky-800 hover:bg-sky-900' },
    action: { box: 'border-emerald-200 bg-emerald-50 text-emerald-950', icon: ArrowRight, button: 'bg-emerald-700 hover:bg-emerald-800' },
    warning: { box: 'border-amber-200 bg-amber-50 text-amber-950', icon: CircleAlert, button: 'bg-amber-700 hover:bg-amber-800' },
    done: { box: 'border-emerald-200 bg-emerald-50 text-emerald-950', icon: PartyPopper, button: 'bg-emerald-700 hover:bg-emerald-800' },
};

export function CycleJourney({ steps, view, onView, next, onAction, busy }: {
    steps: JourneyStep[];
    view: CycleView;
    onView: (view: CycleView) => void;
    next: NextStep;
    onAction: () => void;
    busy: boolean;
}) {
    const tone = toneStyles[next.tone];
    const Icon = tone.icon;
    const navRef = useRef<HTMLElement>(null);
    // Al cambiar de etapa se vuelve arriba: en el celular el contenido de la etapa queda
    // justo debajo de esta guía, y antes había que bajar ~650px para verlo.
    const choose = (target: CycleView) => {
        onView(target);
        const scroller = navRef.current?.closest('.overflow-y-auto');
        if (scroller && scroller.scrollTop > 0) scroller.scrollTo({ top: 0 });
    };
    return (
        <div className="contents sm:flex sm:flex-col sm:gap-4">
            <div className={`flex flex-col gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 ${tone.box}`} role="status">
                <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/80 shadow-sm"><Icon size={19} aria-hidden="true" /></span>
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] opacity-70">Ahora te toca</p>
                        <p className="mt-0.5 text-base font-bold leading-snug">{next.title}</p>
                        <p className="mt-1 max-w-2xl text-sm leading-relaxed opacity-80">{next.detail}</p>
                    </div>
                </div>
                {next.action && next.actionLabel && (
                    <button type="button" disabled={busy} onClick={onAction} className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold text-white transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-50 ${tone.button}`}>
                        {next.actionLabel} <ArrowRight size={16} aria-hidden="true" />
                    </button>
                )}
            </div>

            {/* Celular: los pasos van primero y quedan fijos arriba al desplazarse. */}
            <nav ref={navRef} aria-label="Pasos del cierre" className="sticky -top-5 z-10 -mx-3 -mt-5 order-first bg-slate-50/95 px-3 py-2 backdrop-blur sm:static sm:order-none sm:mx-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
                <ol className={`grid ${steps.length > 4 ? "grid-cols-5" : "grid-cols-4"} gap-1.5 sm:grid-cols-2 sm:gap-2 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none`}>
                    {steps.map((step, index) => {
                        const active = step.view === view;
                        return (
                            <li key={step.view}>
                                <button
                                    type="button"
                                    aria-current={active ? 'step' : undefined}
                                    onClick={() => choose(step.view)}
                                    aria-label={`${index + 1}. ${step.title}`}
                                    className={`group flex h-full min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1.5 text-center sm:flex-row sm:justify-start sm:gap-3 sm:px-3 sm:py-3 sm:text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${active ? 'border-slate-900 bg-slate-900 text-white shadow-md' : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'}`}
                                >
                                    <span className={`hidden size-8 shrink-0 sm:flex items-center justify-center rounded-full font-mono text-sm font-bold ${active ? 'bg-white text-slate-900' : step.done ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                        {step.done && !active ? <CheckCircle2 size={17} aria-label="Completado" /> : index + 1}
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block text-xs font-bold leading-tight sm:hidden"><span className="font-mono">{index + 1}</span> {step.short || step.title}</span>
                                        <span className="hidden text-sm font-bold leading-tight sm:block">{step.title}</span>
                                        <span className={`mt-0.5 hidden truncate text-xs sm:block ${active ? 'text-slate-300' : 'text-slate-500'}`}>{step.caption}</span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ol>
            </nav>
        </div>
    );
}
