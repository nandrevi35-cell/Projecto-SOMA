'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, ChartPie, CircleDollarSign, X } from 'lucide-react';
import GeneralSummaryTab from './GeneralSummaryTab';
import InterestDistributionTab from './InterestDistributionTab';
import AnnualCloseoutTab from './AnnualCloseoutTab';

interface ReportsTabProps {
  groupId: string;
  cycleYear: number;
  groupConfig?: Record<string, { enabled?: boolean }>;
  loansEnabled: boolean;
  onOpenSuspensionDetails?: (memberId: string) => void;
}

type AnnualView = 'distribution' | 'closeout' | null;

export default function ReportsTab({ groupId, cycleYear, groupConfig, loansEnabled, onOpenSuspensionDetails }: ReportsTabProps) {
  const [annualView, setAnnualView] = useState<AnnualView>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!annualView) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      // Los informes contienen sus propios diálogos de ajustes y entregas.
      if (document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setAnnualView(null);
      }
      if (event.key !== 'Tab') return;
      const dialog = document.getElementById('annual-report-dialog');
      const focusable = dialog?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      openerRef.current?.focus();
    };
  }, [annualView]);

  const openView = (view: Exclude<AnnualView, null>, opener: HTMLButtonElement) => {
    openerRef.current = opener;
    setAnnualView(view);
  };

  const title = annualView === 'distribution' ? 'Repartición anual' : 'Cierre anual';

  return (
    <div className="space-y-6">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Informes del ciclo</p>
          <p className="mt-0.5 text-sm font-semibold text-slate-800">Consulta el reparto o gestiona las devoluciones sin salir del resumen.</p>
        </div>
        <div className={`grid gap-2 sm:flex sm:shrink-0 ${loansEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {loansEnabled && (
            <button
              type="button"
              onClick={(event) => openView('distribution', event.currentTarget)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-900 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:text-sm"
            >
              <ChartPie size={17} aria-hidden="true" />
              <span>Repartición anual</span>
              <ArrowUpRight size={14} className="hidden sm:block" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={(event) => openView('closeout', event.currentTarget)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-950 transition-colors hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 sm:text-sm"
          >
            <CircleDollarSign size={17} aria-hidden="true" />
            <span>Cierre anual</span>
            <ArrowUpRight size={14} className="hidden sm:block" aria-hidden="true" />
          </button>
        </div>
      </div>

      <GeneralSummaryTab groupId={groupId} cycleYear={cycleYear} groupConfig={groupConfig} />

      {annualView && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[90] flex items-stretch justify-center bg-slate-950/70 sm:p-4 lg:p-6" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setAnnualView(null);
        }}>
          <div
            id="annual-report-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="annual-report-title"
            className="flex h-full w-full max-w-[92rem] flex-col overflow-hidden bg-slate-50 shadow-2xl sm:rounded-2xl"
          >
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${annualView === 'distribution' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                  {annualView === 'distribution' ? <ChartPie size={19} aria-hidden="true" /> : <CircleDollarSign size={19} aria-hidden="true" />}
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Informes del ciclo</p>
                  <h2 id="annual-report-title" className="truncate text-base font-black text-slate-900 sm:text-lg">{title}</h2>
                </div>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setAnnualView(null)}
                aria-label={`Cerrar ${title.toLowerCase()}`}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-5 sm:px-6 sm:py-7 lg:px-8">
              {annualView === 'distribution' ? (
                <InterestDistributionTab groupId={groupId} cycleYear={cycleYear} onOpenSuspensionDetails={onOpenSuspensionDetails} />
              ) : (
                <AnnualCloseoutTab groupId={groupId} cycleYear={cycleYear} onOpenSuspensionDetails={onOpenSuspensionDetails} />
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
