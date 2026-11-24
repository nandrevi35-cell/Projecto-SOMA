import Link from 'next/link';
import { ArrowLeft, Check, ShieldCheck, Smartphone } from 'lucide-react';
import { InstallApp } from '@/components/pwa/InstallApp';

// Instalar SOMA en el celular: es la misma página web instalada como app (PWA, ver app/manifest.ts),
// para Android y iPhone, siempre al día. Reemplaza la descarga del APK.
export const metadata = { title: 'Instala SOMA en tu celular' };

export default function InstallPage() {
  return <main className="min-h-screen bg-[#f5f9f7] px-6 py-10 text-slate-800">
    <div className="mx-auto max-w-3xl">
      <Link href="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"><ArrowLeft size={17} /> Volver a SOMA</Link>
      <section className="mt-10 overflow-hidden rounded-[2rem] border border-emerald-100 bg-white shadow-xl shadow-emerald-950/5">
        <div className="bg-gradient-to-br from-emerald-800 to-emerald-600 p-8 text-white sm:p-12">
          <div className="mb-7 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/20 bg-white/10"><Smartphone size={32} /></div>
          <p className="text-xs font-bold tracking-[.25em] text-emerald-100">SOMA EN TU CELULAR</p>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight">Tu ahorro, siempre contigo.</h1>
          <p className="mt-4 text-emerald-50">Instala SOMA en tu pantalla de inicio y ábrela como una app. Funciona en Android y en iPhone.</p>
        </div>
        <div className="p-8 sm:p-12">
          <div className="mb-8 grid gap-4 sm:grid-cols-2">{['Sin descargar archivos', 'Siempre actualizada', 'Resumen de tu ahorro', 'Aportes y préstamos'].map(text => <div key={text} className="flex items-center gap-3 text-sm font-medium"><Check size={18} className="text-emerald-600" />{text}</div>)}</div>
          <h2 className="mb-5 text-lg font-bold">Cómo instalarla</h2>
          <InstallApp />
          <div className="mt-8 border-t border-slate-100 pt-6 text-sm text-slate-600">
            <p><strong className="text-slate-800">¿Tenías la app anterior de SOMA para Android?</strong> Puedes desinstalarla: esta la reemplaza y se actualiza sola. Tus datos están en el servidor, no se pierde nada.</p>
          </div>
          <p className="mt-6 flex items-center gap-2 text-xs text-slate-500"><ShieldCheck size={16} /> Es la página oficial de SOMA: no pide permisos ni instala nada fuera de tu navegador.</p>
        </div>
      </section>
    </div>
  </main>;
}
