"use client";

import { ArrowRight, CheckCircle2, CircleAlert, Compass, PartyPopper } from 'lucide-react';
import type { CycleView, NextStep } from '@/lib/annualCycle';

export interface JourneyStep { view: CycleView; title: string; caption: string; done: boolean }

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
    return (
        <div className="space-y-4">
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

            <nav aria-label="Pasos del cierre">
                <ol className="grid grid-cols-2 gap-2 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
                    {steps.map((step, index) => {
                        const active = step.view === view;
                        return (
                            <li key={step.view}>
                                <button
                                    type="button"
                                    aria-current={active ? 'step' : undefined}
                                    onClick={() => onView(step.view)}
                                    className={`group flex h-full w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${active ? 'border-slate-900 bg-slate-900 text-white shadow-md' : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'}`}
                                >
                                    <span className={`hidden size-8 shrink-0 sm:flex items-center justify-center rounded-full font-mono text-sm font-bold ${active ? 'bg-white text-slate-900' : step.done ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                        {step.done && !active ? <CheckCircle2 size={17} aria-label="Completado" /> : index + 1}
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block text-sm font-bold leading-tight"><span className="font-mono sm:hidden">{index + 1}. </span>{step.title}</span>
                                        <span className={`mt-0.5 block truncate text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>{step.caption}</span>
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
