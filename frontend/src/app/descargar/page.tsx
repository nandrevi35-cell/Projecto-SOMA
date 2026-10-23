import Link from 'next/link';
import { ArrowDownToLine, ArrowLeft, Check, ShieldCheck, Smartphone } from 'lucide-react';
import { backendFetch } from '@/lib/backendFetch';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Descargar SOMA para Android' };

export default async function DownloadPage() {
  let release: { version: string; sha256: string; size: number } | null = null;
  try {
    const response = await backendFetch('/mobile-release/android', { signal: AbortSignal.timeout(5000) }, '');
    if (response.ok) release = await response.json();
  } catch { /* The web app remains available while a release is unavailable. */ }
  return <main className="min-h-screen bg-[#f5f9f7] px-6 py-10 text-slate-800">
    <div className="mx-auto max-w-3xl">
      <Link href="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"><ArrowLeft size={17} /> Volver a SOMA</Link>
      <section className="mt-10 overflow-hidden rounded-[2rem] border border-emerald-100 bg-white shadow-xl shadow-emerald-950/5">
        <div className="bg-gradient-to-br from-emerald-800 to-emerald-600 p-8 text-white sm:p-12">
          <div className="mb-7 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/20 bg-white/10"><Smartphone size={32} /></div>
          <p className="text-xs font-bold tracking-[.25em] text-emerald-100">SOMA PARA ANDROID</p>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight">Tu ahorro, siempre contigo.</h1>
          <p className="mt-4 text-emerald-50">Consulta tus grupos, aportes y préstamos desde tu teléfono.</p>
        </div>
        <div className="p-8 sm:p-12">
          <div className="mb-8 grid gap-4 sm:grid-cols-2">{['Acceso con tu cuenta SOMA', 'Resumen de tu ahorro', 'Aportes y fechas de pago', 'Préstamos y cuotas'].map(text => <div key={text} className="flex items-center gap-3 text-sm font-medium"><Check size={18} className="text-emerald-600" />{text}</div>)}</div>
          {release ? <><a href={`/api/mobile-release/${release.sha256}`} className="inline-flex w-full items-center justify-center gap-3 rounded-2xl bg-emerald-700 px-6 py-4 font-bold text-white transition hover:bg-emerald-800"><ArrowDownToLine size={21} /> Descargar para Android</a><p className="mt-3 text-center text-xs text-slate-500">Versión {release.version} · {(release.size / 1024 / 1024).toFixed(1)} MB</p></> : <p className="rounded-xl bg-slate-50 p-4 text-center font-semibold text-slate-600">La descarga estará disponible próximamente.</p>}
          <div className="mt-8 border-t border-slate-100 pt-6"><h2 className="font-bold">Instalación</h2><ol className="mt-3 list-inside list-decimal space-y-2 text-sm text-slate-600"><li><strong className="text-slate-800">Si ya tenías SOMA instalada, desinstálala primero.</strong> La versión nueva no se instala encima de la anterior. Tus datos están en el servidor: no se pierde nada, solo tendrás que volver a iniciar sesión.</li><li>Descarga el archivo en tu teléfono Android.</li><li>Ábrelo y permite la instalación desde tu navegador cuando Android lo solicite.</li><li>Instala SOMA e inicia sesión con tu cuenta.</li></ol></div>
          <p className="mt-6 flex items-center gap-2 text-xs text-slate-500"><ShieldCheck size={16} /> Descarga oficial de SOMA.</p>
        </div>
      </section>
    </div>
  </main>;
}
