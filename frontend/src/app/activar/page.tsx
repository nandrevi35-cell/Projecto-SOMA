"use client";

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, ChevronLeft } from 'lucide-react';
import { CreatePasswordForm } from '@/components/auth/CreatePasswordForm';
import { onlyDigits } from '@/lib/accountActivation';

// «Crea tu contraseña» (docs/activacion-de-cuentas.md): con la cédula y la contraseña actual
// (la primera vez, la cédula) se crea la propia. Sin códigos por WhatsApp. La abre la app
// Android cuando el login responde ACTIVATION_REQUIRED y vuelve a su login al llegar a /login.
export default function ActivarPage() {
    const router = useRouter();
    // La cédula llega en la URL (?cedula=): vacía al generar la página y leída al hidratar, así
    // el formulario se pinta sin esperar al JavaScript.
    const search = useSyncExternalStore(() => () => {}, () => window.location.search, () => '');
    const cedula = onlyDigits(new URLSearchParams(search).get('cedula') || '', 10);
    const [done, setDone] = useState('');
    // Enlaces viejos «/activar?modo=recuperar»: la recuperación por código vive en /recuperar.
    const recovering = new URLSearchParams(search).get('modo') === 'recuperar';
    useEffect(() => {
        if (recovering) router.replace(`/recuperar${cedula ? `?cedula=${cedula}` : ''}`);
    }, [recovering, cedula, router]);

    return (
        <div className="min-h-screen flex font-sans bg-white">
            <div className="w-full lg:w-1/2 flex items-center justify-center p-6 sm:p-8 lg:p-16 bg-white">
                <div className="w-full max-w-md">
                    <a href="/login" className="inline-flex min-h-11 items-center text-slate-500 hover:text-emerald-700 mb-6 transition-colors text-sm font-medium">
                        <ChevronLeft className="w-4 h-4 mr-1" />
                        Volver a iniciar sesión
                    </a>
                    <span className="block text-xl font-bold tracking-widest uppercase text-slate-900 mb-6">SOMA</span>
                    <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">
                        {done ? '¡Listo!' : 'Crea tu contraseña'}
                    </h1>
                    <p className="text-slate-600 mb-8">
                        {done
                            ? 'Tu contraseña quedó guardada. Entra con tu cédula y la contraseña que acabas de crear.'
                            : 'Si es tu primera vez, tu contraseña actual es tu número de cédula. Elige una nueva que solo tú sepas.'}
                    </p>
                    {done ? (
                        <div className="space-y-6">
                            <div className="flex items-center gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                                    <Check className="h-6 w-6" />
                                </div>
                                <p className="text-emerald-900">Tu cuenta está lista.</p>
                            </div>
                            <button type="button" onClick={() => router.push(`/login?cedula=${done}`)}
                                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2">
                                Iniciar sesión <ArrowRight className="w-5 h-5" />
                            </button>
                        </div>
                    ) : (
                        <>
                            <CreatePasswordForm key={cedula} cedula={cedula} onDone={(value) => setDone(value)} />
                            <p className="mt-6 text-center text-sm text-slate-600">
                                ¿Olvidaste tu contraseña?{' '}
                                <a href={`/recuperar${cedula ? `?cedula=${cedula}` : ''}`} className="font-bold text-emerald-700 hover:underline">Recupérala con un código por WhatsApp</a>
                            </p>
                        </>
                    )}
                </div>
            </div>
            <div className="hidden lg:flex w-1/2 bg-[#047857] items-center justify-center p-16 text-white">
                <div className="max-w-md space-y-6">
                    <h2 className="text-4xl font-extrabold leading-tight">Tu contraseña, solo tuya.</h2>
                    <p className="text-emerald-50">La primera vez entras con tu cédula como usuario y como contraseña. Después, con la que crees aquí.</p>
                    <p className="text-emerald-50">Nadie de SOMA te pedirá tu contraseña. Si alguien lo hace, no la compartas.</p>
                </div>
            </div>
        </div>
    );
}
