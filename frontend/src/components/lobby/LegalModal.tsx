import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Shield, FileText } from 'lucide-react';

interface LegalModalProps {
    isOpen: boolean;
    onClose: () => void;
    type: 'privacy' | 'terms' | null;
}

export const LegalModal = ({ isOpen, onClose, type }: LegalModalProps) => {
    if (!type) return null;

    const content = {
        privacy: {
            title: "Política de Privacidad",
            icon: <Shield className="w-6 h-6 text-emerald-600" />,
            body: (
                <div className="space-y-4 text-slate-600">
                    <p><strong>Última actualización: Enero 2025</strong></p>
                    <p>En SOMA Technologies, nos tomamos muy en serio la privacidad de su información.</p>

                    <h4 className="font-bold text-slate-900 mt-4">1. Recopilación de Información</h4>
                    <p>Recopilamos información que usted nos proporciona directamente, como su número de teléfono y nombre, cuando se registra en nuestra plataforma. También almacenamos datos generados por su actividad en los grupos de ahorro.</p>

                    <h4 className="font-bold text-slate-900 mt-4">2. Uso de la Información</h4>
                    <ul className="list-disc pl-5 space-y-1">
                        <li>Facilitar la gestión de sus grupos de ahorro.</li>
                        <li>Verificar su identidad y proteger su cuenta.</li>
                        <li>Enviar notificaciones importantes (ej. confirmaciones de pago).</li>
                    </ul>

                    <h4 className="font-bold text-slate-900 mt-4">3. Seguridad de Datos</h4>
                    <p>Implementamos medidas de seguridad de nivel industrial (encriptación SSL/TLS) para proteger sus datos. Su información financiera no se comparte sin su consentimiento.</p>
                </div>
            )
        },
        terms: {
            title: "Términos de Servicio",
            icon: <FileText className="w-6 h-6 text-emerald-600" />,
            body: (
                <div className="space-y-4 text-slate-600">
                    <p><strong>Última actualización: Enero 2025</strong></p>
                    <p>Bienvenido a SOMA. Al utilizar nuestra plataforma, usted acepta cumplir con los siguientes términos.</p>

                    <h4 className="font-bold text-slate-900 mt-4">1. Uso del Servicio</h4>
                    <p>SOMA es una herramienta para administración de grupos. No actuamos como banco. La responsabilidad de los fondos recae en los administradores.</p>

                    <h4 className="font-bold text-slate-900 mt-4">2. Responsabilidades</h4>
                    <ul className="list-disc pl-5 space-y-1">
                        <li>Proporcionar información veraz.</li>
                        <li>Mantener la confidencialidad de su acceso.</li>
                        <li>No utilizar el servicio para actividades ilícitas.</li>
                    </ul>

                    <h4 className="font-bold text-slate-900 mt-4">3. Limitación de Responsabilidad</h4>
                    <p>SOMA no se hace responsable por disputas entre miembros ni pérdidas por mala administración.</p>
                </div>
            )
        }
    };

    const currentContent = content[type];

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
                    />
                    <motion.div
                        initial={{ scale: 0.95, opacity: 0, y: 20 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.95, opacity: 0, y: 20 }}
                        className="relative bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[80vh] flex flex-col overflow-hidden"
                    >
                        {/* Header */}
                        <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-emerald-100 rounded-full flex items-center justify-center">
                                    {currentContent.icon}
                                </div>
                                <h3 className="text-xl font-bold text-slate-900">{currentContent.title}</h3>
                            </div>
                            <button
                                onClick={onClose}
                                className="p-2 hover:bg-slate-200 rounded-full transition-colors"
                            >
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>

                        {/* Scrollable Content */}
                        <div className="p-8 overflow-y-auto">
                            <div className="prose prose-slate max-w-none">
                                {currentContent.body}
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="p-6 border-t border-slate-100 bg-slate-50 text-right">
                            <button
                                onClick={onClose}
                                className="px-6 py-2 bg-slate-900 text-white rounded-lg font-bold hover:bg-slate-800 transition-colors"
                            >
                                Entendido
                            </button>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};
