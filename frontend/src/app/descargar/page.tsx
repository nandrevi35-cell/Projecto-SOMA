import Link from 'next/link';
import { ArrowDownToLine, ArrowLeft, Check, ShieldCheck, Smartphone } from 'lucide-react';
import { InstallApp } from '@/components/pwa/InstallApp';
import { backendFetch } from '@/lib/backendFetch';

// Instalar SOMA en el celular: la vía principal es la misma página web instalada como app (PWA,
// ver app/manifest.ts), para Android y iPhone. Desde el 2026-12-14 también se ofrece la app de
// Android (APK 0.4.0+, que muestra el mismo panel web) como opción, solo si hay una versión publicada.
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Instala SOMA en tu celular' };

type Release = { version: string; sha256: string; size: number };

async function androidRelease(): Promise<Release | null> {
  try {
    const response = await backendFetch('/mobile-release/android', { signal: AbortSignal.timeout(5000) }, '');
    if (!response.ok) return null;
    const data = await response.json() as Partial<Release>;
    return typeof data.version === 'string' && typeof data.sha256 === 'string' && /^[a-f0-9]{64}$/.test(data.sha256) && Number.isFinite(data.size)
      ? { version: data.version, sha256: data.sha256, size: Number(data.size) }
      : null;
  } catch {
    return null; // Sin APK disponible, la página sigue ofreciendo la PWA.
  }
}

export default async function InstallPage() {
  const release = await androidRelease();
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
          {release && <div className="mt-8 rounded-[1.5rem] border border-emerald-100 bg-emerald-50/60 p-6">
            <h2 className="text-lg font-bold">¿Prefieres la app para Android?</h2>
            <p className="mt-2 text-sm text-slate-600">Es la misma SOMA, con tu panel completo, en una app que se instala con un archivo. Solo para Android.</p>
            <a href={`/api/mobile-release/${release.sha256}`} className="press mt-5 inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-2xl bg-emerald-700 px-6 py-3 font-bold text-white transition hover:bg-emerald-800"><ArrowDownToLine size={21} /> Descargar la app para Android</a>
            <p className="mt-2 text-center text-xs text-slate-500">Versión {release.version} · {(release.size / 1024 / 1024).toFixed(1)} MB</p>
            <ol className="mt-5 list-inside list-decimal space-y-2 text-sm text-slate-600">
              <li>Descarga el archivo en tu teléfono Android y ábrelo.</li>
              <li>Si Android lo pide, permite instalar apps desde tu navegador.</li>
              <li>Instala SOMA y entra con tu cédula y tu contraseña.</li>
            </ol>
            <p className="mt-4 text-sm text-slate-600"><strong className="text-slate-800">¿Ya tienes la app de SOMA?</strong> Ábrela y toca «Actualizar» cuando te lo ofrezca. Si tu versión es anterior a la 0.3.3, desinstálala primero y luego instala esta: tus datos están en el servidor, no se pierde nada.</p>
          </div>}
          <p className="mt-6 flex items-center gap-2 text-xs text-slate-500"><ShieldCheck size={16} /> Es la página oficial de SOMA: no pide permisos ni instala nada fuera de tu navegador.</p>
        </div>
      </section>
    </div>
  </main>;
}
