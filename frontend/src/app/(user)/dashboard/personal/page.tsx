'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronLeft, ChevronRight, Wallet } from 'lucide-react';

type Movement = { id: string; kind: 'income' | 'expense'; amount: string; occurred_on: string; description: string; category_name?: string };
type Pending = { id: string; kind: 'income' | 'expense'; amount: string; description: string; due_on: string; frequency: string };
type Loan = { id: string; borrower_name: string; outstanding_amount: string; original_amount: string };
type Budget = { id: string; category_name: string; amount: string };
type Recurrence = { id: string; description: string; kind: 'income' | 'expense'; amount: string; frequency: string };
type LinkedGroup = { id: string; name: string; capital_available: number };
type Personal = {
  month: string;
  summary: { income: string; expense: string; personal_balance: number; pending_expenses: string };
  transactions: Movement[];
  obligations: Pending[];
  loans: Loan[];
  budgets: Budget[];
  recurrences: Recurrence[];
  linked_groups: LinkedGroup[];
};

const money = (value: number | string) => new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(Number(value || 0));
const displayDate = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('es-EC');
function shiftMonth(month: string, offset: number) {
  const date = new Date(`${month}-15T12:00:00`);
  date.setMonth(date.getMonth() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export default function MyPersonalManagement() {
  const [month, setMonth] = useState<string>();
  const [data, setData] = useState<Personal>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/user/personal${month ? `?month=${month}` : ''}`, { cache: 'no-store' });
      if (response.status === 404) { setUnavailable(true); setData(undefined); return; }
      if (!response.ok) throw new Error('No se pudo cargar tu gestión personal.');
      const value: Personal = await response.json();
      setUnavailable(false);
      setData(value);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar tu gestión personal.');
    } finally { setLoading(false); }
  }, [month]);
  useEffect(() => { void load(); }, [load]);

  return <main className="mx-auto max-w-6xl space-y-6 p-4 pb-12 sm:p-8">
    <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline"><ArrowLeft size={18} /> Volver a mis grupos</Link>
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Mi gestión personal</h1><p className="mt-1 text-sm text-slate-600">Consulta tus valores y movimientos registrados.</p></div>
      {data && <div className="flex items-center gap-2 rounded-xl border bg-white p-1">
        <button type="button" aria-label="Mes anterior" onClick={() => setMonth(shiftMonth(data.month, -1))} className="rounded-lg p-2 hover:bg-slate-100"><ChevronLeft size={20} /></button>
        <span className="min-w-36 text-center text-sm font-semibold capitalize">{new Date(`${data.month}-15T12:00:00`).toLocaleDateString('es-EC', { month: 'long', year: 'numeric' })}</span>
        <button type="button" aria-label="Mes siguiente" onClick={() => setMonth(shiftMonth(data.month, 1))} className="rounded-lg p-2 hover:bg-slate-100"><ChevronRight size={20} /></button>
      </div>}
    </div>
    {loading && <p role="status" className="rounded-2xl bg-white p-6 text-slate-600">Cargando gestión personal…</p>}
    {!loading && error && <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-800">{error} <button onClick={() => void load()} className="ml-2 font-semibold underline">Reintentar</button></div>}
    {!loading && unavailable && <p className="rounded-2xl bg-white p-6 text-slate-600">Tu gestión personal no está habilitada. Consulta con el administrador.</p>}
    {!loading && data && <>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Resumen personal">
        {([['Saldo personal', data.summary.personal_balance], ['Ingresos del mes', data.summary.income], ['Gastos del mes', data.summary.expense], ['Gastos pendientes', data.summary.pending_expenses]] as const).map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-xl font-bold text-slate-900">{money(value)}</p></div>)}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 flex items-center gap-2 text-lg font-bold"><Wallet className="text-emerald-700" size={20} /> Valores por confirmar</h2>
        {data.obligations.length === 0 ? <p className="text-sm text-slate-500">No tienes valores pendientes.</p> : <div className="divide-y">{data.obligations.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="font-medium">{item.description}</p><p className="text-sm text-slate-500">{item.kind === 'income' ? 'Por cobrar' : 'Por pagar'} · {displayDate(item.due_on)} · {item.frequency === 'one_time' ? 'Una vez' : 'Habitual'}</p></div><span className="font-semibold">{money(item.amount)}</span></div>)}</div>}
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold">Movimientos del mes</h2>{data.transactions.length === 0 ? <p className="text-sm text-slate-500">No hay movimientos en este mes.</p> : <div className="divide-y">{data.transactions.map(item => <div key={item.id} className="flex justify-between gap-3 py-3"><div><p className="font-medium">{item.description}</p><p className="text-sm text-slate-500">{displayDate(item.occurred_on)}{item.category_name ? ` · ${item.category_name}` : ''}</p></div><span className={item.kind === 'income' ? 'font-semibold text-emerald-700' : 'font-semibold text-slate-800'}>{item.kind === 'income' ? '+' : '−'}{money(item.amount)}</span></div>)}</div>}</section>
        <div className="space-y-5"><section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold">Préstamos entregados</h2>{data.loans.length === 0 ? <p className="text-sm text-slate-500">No tienes préstamos activos.</p> : data.loans.map(item => <div key={item.id} className="flex justify-between gap-3 border-t py-3"><span>{item.borrower_name}</span><span className="font-semibold">{money(item.outstanding_amount)} pendiente</span></div>)}</section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold">Registros habituales</h2>{data.recurrences.length === 0 ? <p className="text-sm text-slate-500">No hay registros habituales activos.</p> : data.recurrences.map(item => <div key={item.id} className="flex justify-between gap-3 border-t py-3"><span>{item.description}<small className="block text-slate-500">{item.kind === 'income' ? 'Ingreso' : 'Gasto'} · {item.frequency}</small></span><span className="font-semibold">{money(item.amount)}</span></div>)}</section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold">Presupuestos del mes</h2>{data.budgets.length === 0 ? <p className="text-sm text-slate-500">No hay presupuestos definidos.</p> : data.budgets.map(item => <div key={item.id} className="flex justify-between gap-3 border-t py-3"><span>{item.category_name}</span><span className="font-semibold">{money(item.amount)}</span></div>)}</section>
          {data.linked_groups.length > 0 && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold">Grupos vinculados</h2>{data.linked_groups.map(item => <div key={item.id} className="flex justify-between gap-3 border-t py-3"><span>{item.name}</span><span className="font-semibold">{money(item.capital_available)}</span></div>)}</section>}</div>
      </div>
    </>}
  </main>;
}
