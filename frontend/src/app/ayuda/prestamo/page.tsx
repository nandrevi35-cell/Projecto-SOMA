import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, MessageCircle } from 'lucide-react';

// «Pide un préstamo»: el video tutorial y los pasos. Es el enlace que SOMA manda por WhatsApp a
// quien pide un préstamo por mensaje (backend LoanInquiryService). El video vive en el
// servidor (`/api/tutoriales/prestamo.mp4` → backend `/tutorials/prestamo.mp4`, con su portada `.jpg`), no en el repositorio.
export const metadata = {
    title: 'Pide tu préstamo en SOMA',
    description: 'Video corto: cómo pedir un préstamo desde SOMA, paso a paso.',
};

const STEPS = [
    { title: 'Entra a SOMA', text: 'Con tu cédula y tu contraseña.' },
    { title: 'Abre tu grupo y toca Préstamo', text: 'Está en la barra de abajo.' },
    { title: 'Toca Nueva solicitud', text: 'Elige cuánto necesitas y en cuántos meses lo pagas. Antes de enviar ves cuánto pagarías cada mes.' },
    { title: 'Espera la respuesta', text: 'La administración la revisa y te responde por WhatsApp.' },
];

export default function LoanTutorialPage() {
    return (
        <main className="min-h-dvh bg-[#F6F5F0] text-[#13251A]">
            <header className="mx-auto max-w-5xl px-5 pt-6 sm:pt-10">
                <Link href="/login" className="inline-flex items-center gap-2">
                    <Image src="/brand/soma-iso.svg" alt="" width={36} height={36} />
                    <span className="font-display text-lg font-extrabold tracking-wide text-[#1E4D2B]">SOMA</span>
                </Link>
            </header>
            <div className="mx-auto flex max-w-5xl flex-col gap-8 px-5 py-6 sm:py-10 lg:flex-row lg:items-start lg:gap-10">
                <section className="flex-1">
                    <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#9A7A2C]">Préstamos</p>
                    <h1 className="mt-2 font-display text-4xl font-extrabold leading-tight text-[#1E4D2B] sm:text-5xl">Pide tu préstamo desde SOMA</h1>
                    <p className="mt-3 max-w-md text-base text-[#4B5A50]">Los préstamos no se piden por mensaje: en SOMA queda todo registrado y ves tu plan de pago antes de enviar. Mira cómo en menos de dos minutos.</p>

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

                    <Link href="/login" className="press mt-8 inline-flex min-h-12 items-center gap-2 rounded-2xl bg-[#1E4D2B] px-6 text-base font-black text-[#F6F5F0] shadow-[0_14px_30px_-18px_rgba(30,77,43,0.9)]">
                        Entrar a SOMA <ArrowRight className="h-5 w-5" />
                    </Link>
                    <p className="mt-4 flex items-center gap-2 text-sm text-[#4B5A50]">
                        <MessageCircle className="h-4 w-4 text-[#2E7D4F]" /> ¿Dudas? Responde al mensaje de WhatsApp de SOMA.
                    </p>
                </section>

                {/* En el celular, el video va primero: es a lo que viene quien abre el enlace de WhatsApp. */}
                <section className="order-first mx-auto w-full max-w-[300px] shrink-0 sm:max-w-[360px] lg:order-last lg:mx-0" aria-label="Video tutorial">
                    <div className="overflow-hidden rounded-[32px] bg-[#13251A] p-2 shadow-[0_30px_60px_-30px_rgba(19,37,26,0.8)] ring-4 ring-[#C9A24A]/40">
                        <video
                            className="aspect-[9/16] w-full rounded-[26px] bg-[#1E4D2B]"
                            src="/api/tutoriales/prestamo.mp4?v=2"
                            poster="/api/tutoriales/prestamo.jpg?v=2"
                            controls
                            playsInline
                            preload="metadata"
                        >
                            Tu navegador no puede reproducir este video.
                        </video>
                    </div>
                </section>
            </div>
        </main>
    );
}
