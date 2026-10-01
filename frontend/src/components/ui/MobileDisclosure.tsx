'use client';
import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/** Keeps secondary tools within reach without displacing the mobile task. */
export default function MobileDisclosure({ title, value, children }: {
  title: string; value?: React.ReactNode; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <section className="rounded-2xl border border-slate-200 bg-white sm:contents">
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left sm:hidden">
      <span className="min-w-0 flex-1 text-sm font-bold text-slate-700">{title}</span>
      {value && <span className="text-base font-black tabular-nums text-emerald-800">{value}</span>}
      <ChevronDown aria-hidden="true" className={`h-5 w-5 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
    <div id={id} className={`${open ? 'block' : 'hidden'} space-y-3 p-3 sm:block sm:space-y-0 sm:p-0`}>{children}</div>
  </section>;
}
