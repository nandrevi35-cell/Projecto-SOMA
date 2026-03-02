"use client";

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Shield, Clock, BarChart3, Zap, Lock,
  Smartphone, ArrowRight, Menu, X, Plus, Users, MessageCircle
} from 'lucide-react';
import { FeatureCard } from '@/components/lobby/FeatureCard';
import { ContextualDashboard } from '@/components/lobby/ContextualDashboard';

// --- COMPONENTS ---

// Mock components used for the "How it Works" section - kept purely visual here or could be extracted too.
// For now, let's keep the simple visual ones here if they are small, or extract them if complex.
// The user asked for "organization", so let's check if we missed anything.
// ContextualDashboard already has its own mocks.
// Wait, the "How it Works" section uses: MockGroupForm, MockInviteCard, MockBotAction.
// These are DUPLICATED in ContextualDashboard.tsx now. 
// We should export them from a common place or just redefine them if they are small.
// To be clean, let's export them from a separate file or just keep them here if they are specific to the landing page flow visualizations.
// Actually, looking at the previous file content, ContextualDashboard had its own definitions.
// Let's keep them here for the timeline visual to ensure it doesn't break.

const MockGroupForm = () => (
  <div className="bg-white p-5 rounded-xl shadow-lg border border-slate-100 max-w-xs mx-auto transform rotate-2 hover:rotate-0 transition-transform duration-300">
    <div className="space-y-3">
      <div>
        <div className="text-[10px] text-slate-500 font-bold mb-1">Nombre del Grupo</div>
        <div className="h-8 w-full bg-slate-50 rounded border border-slate-200 flex items-center px-2 text-xs text-slate-800">Ahorro Familiar 2025</div>
      </div>
      <div className="flex gap-2">
        <div className="flex-1">
          <div className="text-[10px] text-slate-500 font-bold mb-1">Cuota</div>
          <div className="h-8 w-full bg-slate-50 rounded border border-slate-200 flex items-center px-2 text-xs text-slate-800">$50.00</div>
        </div>
        <div className="flex-1">
          <div className="text-[10px] text-slate-500 font-bold mb-1">Periodo</div>
          <div className="h-8 w-full bg-slate-50 rounded border border-slate-200 flex items-center px-2 text-xs text-slate-800">Mensual</div>
        </div>
      </div>
      <div className="h-8 w-full bg-emerald-500 rounded text-white text-xs flex items-center justify-center font-bold shadow-md cursor-pointer mt-2">Guardar Configuración</div>
    </div>
  </div>
);

const MockInviteCard = () => (
  <div className="bg-white p-4 rounded-xl shadow-lg border border-slate-100 max-w-xs mx-auto transform -rotate-2 hover:rotate-0 transition-transform duration-300 flex items-center gap-4">
    <div className="font-bold text-slate-500 w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
      JP
    </div>
    <div className="flex-1">
      <div className="text-xs font-bold text-slate-900">Miembro Registrado</div>
      <div className="text-[10px] text-slate-500">Juan Pérez - +593 99...</div>
    </div>
    <div className="bg-emerald-50 px-2 py-1 rounded text-[10px] text-emerald-700 font-bold">
      Activo
    </div>
  </div>
);

const MockBotAction = () => (
  <div className="bg-white p-4 rounded-xl shadow-lg border border-slate-100 max-w-xs mx-auto transform rotate-1 hover:rotate-0 transition-transform duration-300">
    <div className="flex items-start gap-3">
      <div className="w-8 h-8 rounded-full bg-emerald-600 flex items-center justify-center shrink-0">
        <Zap className="w-4 h-4 text-white" />
      </div>
      <div className="bg-emerald-50 rounded-lg rounded-tl-none p-3 text-xs text-slate-600">
        <p className="font-bold text-emerald-800 mb-1">SOMA Bot</p>
        Hola Juan, tu aporte de enero está pendiente. ¿Deseas pagar ahora?
      </div>
    </div>
  </div>
);

import { LegalModal } from '@/components/lobby/LegalModal';

// ... existing imports ...

export default function SomaLanding() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // State for Legal Modals
  const [legalModal, setLegalModal] = useState<{ open: boolean; type: 'privacy' | 'terms' | null }>({
    open: false,
    type: null
  });

  const openLegal = (type: 'privacy' | 'terms') => setLegalModal({ open: true, type });
  const closeLegal = () => setLegalModal({ open: false, type: null });

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 overflow-x-hidden font-sans">

      {/* --- MODALS --- */}
      <LegalModal isOpen={legalModal.open} type={legalModal.type} onClose={closeLegal} />

      {/* ... Rest of code ... */}
      <motion.header
        className={`fixed top-0 w-full z-50 transition-all duration-300 ${scrolled ? 'bg-white/90 backdrop-blur-md shadow-sm py-3' : 'bg-transparent py-5'
          }`}
      >
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="/logo.png" alt="SOMA" className="h-10 w-auto" />
            <button className="md:hidden" onClick={() => setMobileMenuOpen(!mobileMenuOpen)}>
              {mobileMenuOpen ? <X /> : <Menu />}
            </button>
          </div>

          {/* Desktop Nav */}
          <nav className="hidden md:flex items-center gap-1 bg-slate-50/50 p-1 rounded-full border border-slate-200/50 backdrop-blur-sm">
            <a href="#caracteristicas" className="px-5 py-2 text-sm font-medium text-slate-600 hover:text-emerald-700 hover:bg-white rounded-full transition-all">Características</a>
            <a href="#como-funciona" className="px-5 py-2 text-sm font-medium text-slate-600 hover:text-emerald-700 hover:bg-white rounded-full transition-all">Cómo funciona</a>
            <a href="#faq" className="px-5 py-2 text-sm font-medium text-slate-600 hover:text-emerald-700 hover:bg-white rounded-full transition-all">FAQ</a>
          </nav>

          {/* Auth Buttons */}
          <div className="hidden md:flex items-center gap-4">
            <a href="/login" className="text-sm font-bold text-slate-600 hover:text-emerald-600">Ingresar</a>
            <a
              href="/registro"
              className="bg-slate-900 text-white px-6 py-2.5 rounded-full text-sm font-bold hover:bg-slate-800 transition-all shadow-lg hover:shadow-slate-900/20 flex items-center gap-2"
            >
              Crear Cuenta <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </div>
      </motion.header>

      {/* Mobile Menu Panel */}
      {mobileMenuOpen && (
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          className="fixed top-16 left-0 right-0 z-40 md:hidden bg-white shadow-xl border-b border-slate-100 p-6"
        >
          <nav className="flex flex-col gap-4 mb-6">
            <a href="#caracteristicas" onClick={() => setMobileMenuOpen(false)} className="text-slate-700 font-medium hover:text-emerald-600 transition-colors py-2">Características</a>
            <a href="#como-funciona" onClick={() => setMobileMenuOpen(false)} className="text-slate-700 font-medium hover:text-emerald-600 transition-colors py-2">Cómo funciona</a>
            <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="text-slate-700 font-medium hover:text-emerald-600 transition-colors py-2">FAQ</a>
          </nav>
          <div className="flex flex-col gap-3 pt-4 border-t border-slate-100">
            <a href="/login" className="w-full py-3 text-center font-bold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors">
              Iniciar Sesión
            </a>
            <a href="/registro" className="w-full py-3 text-center font-bold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2">
              Crear Cuenta <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </motion.div>
      )}



      {/* --- HERO SECTION --- */}
      <section className="pt-32 pb-20 lg:pt-48 lg:pb-32 px-6 relative">
        <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-16 items-center">

          {/* Text Content */}
          <motion.div
            initial={{ opacity: 0, x: -50 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.8 }}
          >
            <div className="inline-flex items-center gap-2 bg-emerald-100 border border-emerald-200 text-emerald-800 px-4 py-1.5 rounded-full text-sm font-semibold mb-8">
              <Shield className="w-4 h-4 fill-emerald-600" />
              <span>Seguridad y Transparencia Total</span>
            </div>

            <h1 className="text-5xl md:text-6xl lg:text-7xl font-bold text-slate-900 leading-[1.1] mb-6 tracking-tight">
              Gestiona tu grupo <br />
              <span className="text-emerald-600">sin el caos manual.</span>
            </h1>

            <p className="text-xl text-slate-600 mb-8 leading-relaxed max-w-lg">
              SOMA automatiza el trabajo sucio: recordatorios de pago, emisión de recibos y balances en tiempo real. Tú lideras, nosotros organizamos.
            </p>

            <div className="flex flex-col sm:flex-row gap-4">
              <a
                href="https://wa.me/593979400335?text=Hola,%20me%20interesa%20m%C3%A1s%20informaci%C3%B3n%20sobre%20SOMA"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-emerald-600 text-white px-8 py-4 rounded-xl text-lg font-bold hover:bg-emerald-700 transition-all shadow-xl hover:shadow-emerald-600/20 hover:-translate-y-1 flex items-center justify-center gap-3"
              >
                <MessageCircle className="w-5 h-5" />
                Contactar por WhatsApp
              </a>
              <a
                href="#como-funciona"
                className="bg-white text-slate-700 border border-slate-200 px-8 py-4 rounded-xl text-lg font-bold hover:border-emerald-500 hover:text-emerald-600 transition-all flex items-center justify-center gap-3"
              >
                <Zap className="w-5 h-5" />
                Ver Cómo Funciona
              </a>
            </div>

            <div className="mt-10 flex items-center gap-4 text-sm text-slate-500 font-medium">
              <div className="flex -space-x-2">
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className={`w-8 h-8 rounded-full border-2 border-white bg-slate-200 flex items-center justify-center text-xs overflow-hidden`}>
                    <img src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${i}`} alt="User" />
                  </div>
                ))}
              </div>
              <p>Ideal para Cajas de Ahorro y Fondos Familiares</p>
            </div>
          </motion.div>

          {/* Interactive Visual */}
          <div className="relative">
            <ContextualDashboard />

          </div>
        </div>
      </section>

      {/* --- FEATURES GRID --- */}
      <section id="caracteristicas" className="py-24 bg-white">
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center max-w-3xl mx-auto mb-20">
            <h2 className="text-3xl md:text-5xl font-bold text-slate-900 mb-6">Un sistema operativo completo para tu comunidad</h2>
            <p className="text-lg text-slate-600">Dejamos atrás las hojas de cálculo confusas. SOMA te da herramientas profesionales simplificadas.</p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            <FeatureCard
              delay={0.1}
              icon={<Shield />}
              title="Libros Contables Inmutables"
              description="Cada transacción genera un hash único. Imposible de alterar, garantizando transparencia absoluta entre miembros."
            />
            <FeatureCard
              delay={0.2}
              icon={<Clock />}
              title="Piloto Automático"
              description="Configura las reglas una vez. SOMA cobra, recuerda y actualiza saldos sin que muevas un dedo."
            />
            <FeatureCard
              delay={0.3}
              icon={<MessageCircle />}
              title="Bot de WhatsApp Integrado"
              description="Los miembros consultan su saldo o suben comprobantes enviando un mensaje. Sin instalar apps extra."
            />
            <FeatureCard
              delay={0.4}
              icon={<BarChart3 />}
              title="Auditoría Visual"
              description="Gráficas claras de quién pagó, quién debe y cuánto dinero hay en caja. Exportable a PDF en un clic."
            />
            <FeatureCard
              delay={0.5}
              icon={<Lock />}
              title="Permisos Granulares"
              description="Define quién puede ver qué. Tesoreros, secretarios y auditores tienen su propio panel de acceso."
            />
            <FeatureCard
              delay={0.6}
              icon={<Smartphone />}
              title="Registro de Pagos"
              description="Los miembros reportan sus pagos subiendo comprobantes o la administración los registra manualmente. Todo se sincroniza automáticamente."
            />
          </div>
        </div>
      </section>

      {/* --- HOW IT WORKS (Timeline) --- */}
      <section id="como-funciona" className="py-24 bg-slate-50 relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 relative z-10">
          <div className="mb-20 text-center">
            <h2 className="text-3xl md:text-4xl font-bold text-slate-900">En marcha en minutos, no días</h2>
          </div>

          <div className="relative">
            {/* Line */}
            <div className="hidden md:block absolute left-1/2 top-0 bottom-0 w-0.5 bg-emerald-200 -translate-x-1/2" />

            {/* --- MOCK COMPONENT HELPERS --- */}

            {[
              {
                title: "Configuración Asistida",
                desc: "Nosotros nos encargamos. La administración configura las reglas, montos y periodicidad por ti.",
                icon: <Plus />,
                visual: <MockGroupForm />
              },
              {
                title: "Registro de Miembros",
                desc: "Facilítanos la lista. Nosotros registramos a cada integrante y verificamos sus números correctamente.",
                icon: <Users />,
                visual: <MockInviteCard />
              },
              {
                title: "Autogestión",
                desc: "SOMA inicia el ciclo de cobros y notificaciones automáticamente.",
                icon: <Zap />,
                visual: <MockBotAction />
              }
            ].map((step, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: idx * 0.2 }}
                className={`flex items-center gap-4 md:gap-12 mb-24 last:mb-0 ${idx % 2 === 0 ? 'md:flex-row' : 'md:flex-row-reverse'} flex-col`}
              >
                {/* Text Side */}
                <div className={`flex-1 ${idx % 2 === 0 ? 'md:text-right' : 'md:text-left'} text-center order-2 md:order-1`}>
                  <h3 className="text-2xl font-bold text-slate-900 mb-3">{step.title}</h3>
                  <p className="text-slate-600 leading-relaxed max-w-sm mx-auto md:mx-0 inline-block">{step.desc}</p>
                </div>

                {/* Center Icon */}
                <div className="w-14 h-14 shrink-0 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/30 z-10 font-bold text-xl relative order-1 md:order-2 ring-4 ring-white">
                  {step.icon}
                </div>

                {/* Visual Side (New) */}
                <div className="flex-1 order-3 md:order-3">
                  <div className="relative">
                    {/* Connecting line to visual for extra fancy points */}
                    <div className={`hidden md:block absolute top-1/2 w-8 h-0.5 bg-emerald-100 ${idx % 2 === 0 ? '-left-8' : '-right-8'}`} />
                    {step.visual}
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* --- FAQ SECTION --- */}
      <section id="faq" className="py-24 bg-white">
        <div className="max-w-3xl mx-auto px-6">
          <h2 className="text-3xl font-bold text-slate-900 text-center mb-12">Preguntas Frecuentes</h2>
          <div className="space-y-4">
            {[
              { q: "¿Es seguro guardar la información financiera?", a: "Absolutamente. Usamos estándares de seguridad bancaria y lo más importante: nunca tocamos el dinero real, solo gestionamos la información contable." },
              { q: "¿Necesito instalar una app?", a: "No. SOMA funciona 100% en la nube y se integra con WhatsApp. Accesible desde cualquier navegador." },
              { q: "¿Qué pasa si un miembro no tiene smartphone?", a: "Los administradores pueden registrar pagos manualmente y el sistema envía confirmaciones por SMS automáticos." }
            ].map((faq, i) => (
              <div key={i} className="border border-slate-200 rounded-xl p-6 hover:border-emerald-500 transition-colors">
                <h4 className="font-bold text-slate-900 mb-2">{faq.q}</h4>
                <p className="text-slate-600 text-sm">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --- CTA FINAL --- */}
      <section className="py-20 px-6">
        <div className="max-w-5xl mx-auto bg-slate-900 rounded-[2.5rem] p-12 md:p-24 text-center relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-full bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
          <div className="relative z-10">
            <h2 className="text-4xl md:text-5xl font-bold text-white mb-6">Recupera tu tranquilidad.</h2>
            <p className="text-xl text-slate-400 mb-10 max-w-2xl mx-auto">
              Deja de ser el "cobrador malo" y conviértete en el administrador eficiente que tu grupo merece.
            </p>
            <a
              href="https://wa.me/593979400335?text=Hola,%20quiero%20solicitar%20acceso%20a%20SOMA"
              target="_blank"
              rel="noopener noreferrer"
              className="bg-emerald-500 text-slate-900 px-10 py-5 rounded-full text-lg font-bold hover:bg-emerald-400 transition-all shadow-xl hover:scale-105 inline-flex items-center gap-2"
            >
              Contactar Administración
              <MessageCircle className="w-5 h-5" />
            </a>
          </div>
        </div>
      </section>

      {/* --- FOOTER --- */}
      <footer className="bg-white border-t border-slate-100 py-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row justify-between items-center gap-6">
          <img src="/logo.png" alt="SOMA" className="h-8 opacity-80" />
          <p className="text-slate-400 text-sm">© 2025 SOMA Technologies. Todos los derechos reservados.</p>
          <div className="flex gap-6">
            <button onClick={() => openLegal('privacy')} className="text-slate-400 hover:text-emerald-600 transition-colors">Privacidad</button>
            <button onClick={() => openLegal('terms')} className="text-slate-400 hover:text-emerald-600 transition-colors">Términos</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
