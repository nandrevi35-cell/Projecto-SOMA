import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, MessageCircle } from 'lucide-react';

// «Eliminar mi cuenta» (docs/eliminar-cuenta.md): la página pública que Google Play pide para
// que cualquiera sepa cómo pedir que se borre su cuenta y sus datos, sin instalar la app.
export const metadata = {
    title: 'Eliminar tu cuenta de SOMA',
    description: 'Cómo pedir que se elimine tu cuenta de SOMA y qué datos se borran.',
};

const STEPS = [
    { title: 'Entra a SOMA', text: 'En la app de Android o en bancasoma.online, con tu cédula y tu contraseña.' },
    { title: 'Abre tu perfil', text: 'Toca tu avatar, arriba.' },
    { title: 'Toca «Eliminar mi cuenta»', text: 'Al final del perfil. Puedes contarnos por qué te vas; es opcional.' },
    { title: 'La administración lo atiende', text: 'En unos días. Mientras tanto puedes cancelar el pedido desde el mismo lugar.' },
];

const DELETED = [
    'Tu teléfono, correo, fecha de nacimiento, sexo, apodo y avatar.',
    'Tus lazos familiares registrados y todo «Mis finanzas» (movimientos, planes, metas).',
    'Tus sesiones y los celulares vinculados: ya no se puede entrar con esa cuenta.',
];

const KEPT = [
    'Si nunca tuviste pagos ni préstamos, no queda nada: la cuenta se borra entera.',
    'Si los tuviste, tu nombre y tu cédula quedan solo junto a esos pagos, préstamos y cierres, porque son las cuentas de tu grupo y las necesitan los demás socios.',
    'Si todavía estás en un ciclo abierto, primero hay que terminarlo o salir del grupo.',
];

export default function DeleteAccountPage() {
    return (
        <main className="min-h-dvh bg-[#F6F5F0] text-[#13251A]">
            <header className="mx-auto max-w-3xl px-5 pt-6 sm:pt-10">
                <Link href="/login" className="inline-flex items-center gap-2">
                    <Image src="/brand/soma-iso.svg" alt="" width={36} height={36} />
                    <span className="font-display text-lg font-extrabold tracking-wide text-[#1E4D2B]">SOMA</span>
                </Link>
            </header>
            <div className="mx-auto max-w-3xl px-5 py-6 sm:py-10">
                <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#9A7A2C]">Tu cuenta</p>
                <h1 className="mt-2 font-display text-4xl font-extrabold leading-tight text-[#1E4D2B] sm:text-5xl">Eliminar tu cuenta de SOMA</h1>
                <p className="mt-3 text-base text-[#4B5A50]">SOMA es la caja de ahorro de tu grupo. Puedes pedir que eliminemos tu cuenta cuando quieras, desde tu perfil.</p>

                <ol className="mt-8 space-y-4">
                    {STEPS.map((step, index) => (
                        <li key={step.title} className="flex gap-4">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1E4D2B] font-display text-lg font-extrabold text-[#C9A24A]">{index + 1}</span>
                            <div>
                                <p className="font-bold">{step.title}</p>
                                <p className="text-sm text-[#4B5A50]">{step.text}</p>
                            </div>
                        </li>
                    ))}
                </ol>

                <Link href="/dashboard/perfil" className="press mt-8 inline-flex min-h-12 items-center gap-2 rounded-2xl bg-[#1E4D2B] px-6 text-base font-black text-[#F6F5F0] shadow-[0_14px_30px_-18px_rgba(30,77,43,0.9)]">
                    Ir a mi perfil <ArrowRight className="h-5 w-5" />
                </Link>

                <section className="mt-10 rounded-[26px] bg-white p-5 shadow-[0_18px_40px_-30px_rgba(19,37,26,0.5)]">
                    <h2 className="font-display text-xl font-extrabold text-[#1E4D2B]">Qué se borra</h2>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#4B5A50]">{DELETED.map((line) => <li key={line}>{line}</li>)}</ul>
                    <h2 className="mt-5 font-display text-xl font-extrabold text-[#1E4D2B]">Qué se conserva</h2>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#4B5A50]">{KEPT.map((line) => <li key={line}>{line}</li>)}</ul>
                </section>

                <p className="mt-6 flex items-start gap-2 text-sm text-[#4B5A50]">
                    <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#2E7D4F]" /> ¿No puedes entrar? Usa «¿Olvidaste tu contraseña?» al iniciar sesión, o pide a la administración de tu grupo que la restablezca, y luego haz el pedido desde tu perfil.
                </p>
                <p className="mt-6 text-sm text-[#4B5A50]">
                    Más detalles en nuestra <Link href="/privacidad" className="font-bold text-[#1E4D2B] underline">política de privacidad</Link>.
                </p>
            </div>
        </main>
    );
}
