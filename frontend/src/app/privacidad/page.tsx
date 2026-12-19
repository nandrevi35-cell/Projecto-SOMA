import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';

// Política de privacidad pública (docs/privacidad.md). Es la que se enlaza en Google Play y en la
// portada. Si cambia lo que SOMA guarda o con quién lo comparte, se actualiza aquí y la fecha.
export const metadata = {
    title: 'Política de privacidad de SOMA',
    description: 'Qué datos guarda SOMA, para qué los usa, con quién los comparte y cómo pedir que se borren.',
};

const UPDATED = '19 de diciembre de 2026';
const CONTACT = 'elnixjo@gmail.com';

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="mt-8">
            <h2 className="font-display text-2xl font-extrabold text-[#1E4D2B]">{title}</h2>
            <div className="mt-2 space-y-2 text-base leading-relaxed text-[#33433A]">{children}</div>
        </section>
    );
}

export default function PrivacyPage() {
    return (
        <main className="min-h-dvh bg-[#F6F5F0] text-[#13251A]">
            <header className="mx-auto max-w-3xl px-5 pt-6 sm:pt-10">
                <Link href="/" className="inline-flex items-center gap-2">
                    <Image src="/brand/soma-iso.svg" alt="" width={36} height={36} />
                    <span className="font-display text-lg font-extrabold tracking-wide text-[#1E4D2B]">SOMA</span>
                </Link>
            </header>
            <article className="mx-auto max-w-3xl px-5 py-6 pb-16 sm:py-10">
                <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#9A7A2C]">Privacidad</p>
                <h1 className="mt-2 font-display text-4xl font-extrabold leading-tight text-[#1E4D2B] sm:text-5xl">Política de privacidad</h1>
                <p className="mt-3 text-sm text-[#4B5A50]">Última actualización: {UPDATED}</p>

                <Section title="Qué es SOMA">
                    <p>
                        SOMA es una herramienta para llevar las cuentas de grupos de ahorro comunitarios («cajas de ahorro»): los aportes de
                        cada socio, sus pagos, los préstamos que el propio grupo acuerda entre sus socios y el reparto de fin de año. SOMA no
                        es un banco ni una entidad financiera: no capta dinero del público, no presta dinero y no mueve dinero por su cuenta.
                        El dinero lo manejan los socios y la administración de cada grupo; SOMA solo lleva el registro.
                    </p>
                    <p>Esta política vale para la página bancasoma.online, la app instalable desde el navegador y la app de Android.</p>
                </Section>

                <Section title="Quién es responsable de tus datos">
                    <p>
                        Nixon Josué Andrade Vélez, Urbanización Emmanuel, Santo Domingo, Ecuador. Correo:{' '}
                        <a className="font-bold text-[#1E4D2B] underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.
                    </p>
                </Section>

                <Section title="Qué datos guardamos">
                    <ul className="list-disc space-y-1 pl-5">
                        <li><strong>Tu identificación:</strong> nombres y apellidos, cédula, fecha de nacimiento y sexo.</li>
                        <li><strong>Tu contacto:</strong> número de WhatsApp y correo.</li>
                        <li><strong>Tu perfil:</strong> apodo y el dibujo que elijas como avatar, si los pones.</li>
                        <li><strong>Las cuentas de tu grupo:</strong> tus aportes, pagos, multas, préstamos, ahorros y lo que recibes en el cierre del año.</li>
                        <li><strong>Comprobantes de pago:</strong> las fotos de transferencias que envías por WhatsApp y lo que se lee en ellas (monto, fecha, banco, número de transacción y nombres).</li>
                        <li><strong>Los mensajes que le escribes a SOMA por WhatsApp</strong> que tienen que ver con tus pagos, tu registro o tus solicitudes.</li>
                        <li><strong>Mis finanzas</strong>, solo si la usas: los movimientos, planes y metas que registras.</li>
                        <li><strong>Seguridad:</strong> tu contraseña guardada cifrada (nunca la vemos), tus sesiones abiertas y los celulares que vinculaste a tu cuenta.</li>
                    </ul>
                    <p>
                        <strong>Huella:</strong> si entras a la app con tu huella, la comprueba tu propio celular; SOMA nunca la recibe ni la guarda.
                        La app no usa tu ubicación, contactos, micrófono ni cámara, ni muestra publicidad.
                    </p>
                </Section>

                <Section title="Para qué los usamos">
                    <ul className="list-disc space-y-1 pl-5">
                        <li>Llevar las cuentas de tu grupo y mostrarte lo que pagaste, lo que debes y lo que te toca.</li>
                        <li>Registrar los pagos que envías por WhatsApp y confirmártelos.</li>
                        <li>Enviarte por WhatsApp recordatorios de pago, avisos de tu grupo, tu plan de préstamo y códigos para recuperar tu contraseña o vincular tu celular.</li>
                        <li>Comprobar que eres tú al entrar y proteger tu cuenta.</li>
                    </ul>
                    <p>No vendemos tus datos ni los usamos para publicidad.</p>
                </Section>

                <Section title="Quién más los ve">
                    <ul className="list-disc space-y-1 pl-5">
                        <li><strong>La administración de tu grupo</strong> ve tus datos y tus cuentas en ese grupo, para poder llevarlas.</li>
                        <li><strong>Los demás socios de tu grupo</strong> ven solo tu nombre y tu estado en el grupo; no ven tu cédula, teléfono, correo ni tus pagos.</li>
                        <li><strong>El chat de WhatsApp de tu grupo</strong>, solo si la administración lo activa: ahí se publican los préstamos del mes (nombre y monto), quién se atrasó ese mes y los saludos de cumpleaños.</li>
                        <li><strong>La persona que responde por ti o que es tu aval</strong>, si la tienes, recibe los avisos que la administración del grupo le asigna.</li>
                        <li><strong>Proveedores que hacen funcionar SOMA</strong>, solo para eso: el servidor donde vive SOMA (Contabo), la red que protege la página (Cloudflare), el lugar donde se guardan las copias de seguridad cifradas (Backblaze) y WhatsApp, por donde viajan los mensajes.</li>
                        <li>Una autoridad, solo si la ley lo exige.</li>
                    </ul>
                </Section>

                <Section title="Cuánto tiempo los guardamos">
                    <p>
                        Mientras tengas tu cuenta. Las cuentas de un grupo (pagos, préstamos, cierres) se conservan aunque dejes el grupo,
                        porque son las cuentas de todos sus socios: si alguien las borrara, las sumas del grupo dejarían de cuadrar.
                    </p>
                </Section>

                <Section title="Cómo se protegen">
                    <p>
                        Todo viaja cifrado (HTTPS). Las contraseñas y los códigos se guardan cifrados. Las copias de seguridad están cifradas.
                        En la app, la llave de tu celular vinculado se guarda en el almacenamiento seguro de Android.
                    </p>
                </Section>

                <Section title="Tus derechos">
                    <p>
                        Según la Ley Orgánica de Protección de Datos Personales del Ecuador, puedes pedir ver tus datos, corregirlos, que se
                        borren, oponerte a un uso o llevártelos. Muchos los cambias tú mismo en tu perfil; otros los corrige la
                        administración cuando se lo pides desde ahí. Para lo demás, escribe a{' '}
                        <a className="font-bold text-[#1E4D2B] underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.
                    </p>
                    <p>
                        <strong>Eliminar tu cuenta:</strong> se pide desde tu perfil.{' '}
                        <Link className="font-bold text-[#1E4D2B] underline" href="/eliminar-cuenta">Aquí explicamos cómo y qué se borra</Link>.
                    </p>
                </Section>

                <Section title="Menores de edad">
                    <p>SOMA no está dirigida a niños. Si un menor de edad es socio de un grupo, lo registra la administración con el permiso de su familia, y sus avisos pueden ir a un adulto responsable.</p>
                </Section>

                <Section title="Cambios">
                    <p>Si esta política cambia, actualizamos esta página y su fecha.</p>
                </Section>
            </article>
        </main>
    );
}
