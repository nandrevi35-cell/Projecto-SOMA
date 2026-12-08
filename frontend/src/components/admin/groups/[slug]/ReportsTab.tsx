'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, CircleDollarSign, X } from 'lucide-react';
import GeneralSummaryTab from './GeneralSummaryTab';
import dynamic from 'next/dynamic';
import Skeleton from '@/components/ui/LoadingSkeleton';

// El cierre del ciclo es el bloque más grande de Reportes y solo se usa al abrir su ventana:
// se carga en ese momento.
const AnnualCloseoutTab = dynamic(() => import('./AnnualCloseoutTab'), {
  loading: () => (
    <div role="status" className="space-y-4">
      <span className="sr-only">Cargando el cierre del ciclo…</span>
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  ),
});

interface ReportsTabProps {
  groupId: string;
  cycleYear: number;
  groupConfig?: Record<string, { enabled?: boolean }>;
  loansEnabled: boolean;
  onOpenSuspensionDetails?: (memberId: string) => void;
}


export default function ReportsTab({ groupId, cycleYear, groupConfig, loansEnabled, onOpenSuspensionDetails }: ReportsTabProps) {
  const [annualOpen, setAnnualOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!annualOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      // Los informes contienen sus propios diálogos de ajustes y entregas.
      if (document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setAnnualOpen(false);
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
  }, [annualOpen]);

  const openAnnual = (opener: HTMLButtonElement) => {
    openerRef.current = opener;
    setAnnualOpen(true);
  };

  const title = `Cierre del ciclo ${cycleYear}`;

  return (
    <div className="space-y-6">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Informes del ciclo</p>
          <p className="mt-0.5 text-sm font-semibold text-slate-800">Reparto de intereses, recibo de cada socio, aprobación y entregas, paso a paso.</p>
        </div>
        <button
          type="button"
          onClick={(event) => openAnnual(event.currentTarget)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          <CircleDollarSign size={17} aria-hidden="true" />
          <span>Cierre del ciclo</span>
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </div>

      <GeneralSummaryTab groupId={groupId} cycleYear={cycleYear} groupConfig={groupConfig} />

      {annualOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[90] flex items-stretch justify-center bg-slate-950/70 sm:p-4 lg:p-6" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setAnnualOpen(false);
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
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <CircleDollarSign size={19} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Informes del ciclo</p>
                  <h2 id="annual-report-title" className="truncate text-base font-black text-slate-900 sm:text-lg">{title}</h2>
                </div>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setAnnualOpen(false)}
                aria-label={`Cerrar ${title.toLowerCase()}`}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-5 sm:px-6 sm:py-7 lg:px-8">
              <AnnualCloseoutTab groupId={groupId} cycleYear={cycleYear} onOpenSuspensionDetails={onOpenSuspensionDetails} showInterest={loansEnabled} />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
