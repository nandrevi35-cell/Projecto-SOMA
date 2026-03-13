'use client';

import React, { useState, useMemo } from 'react';
import { X, Bell, User, Copy, Check, Send, ExternalLink, Calculator, RefreshCw } from 'lucide-react';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';
import { toast } from 'sonner';

interface NotificationModalProps {
    isOpen: boolean;
    onClose: () => void;
    members: Member[];
    fees: Fee[];
    groupConfig: any;
    currentTime: Date;
}

const GREETINGS = [
    "¡Hola {name}! Te saludamos de SOMA. 🚀",
    "Hola {name}, esperamos que estés bien. Te escribimos de parte de SOMA. 👋",
    "Saludos {name}, un gusto saludarte. Te contactamos de SOMA. ✨",
    "Buenos días {name}, te escribimos de SOMA para saludarte. 💼",
    "¡Hola {name}! ¿Cómo vas? Te hablamos desde la administración de SOMA. 📈",
];

const INTROS = [
    "Te recordamos tus valores pendientes acumulados a la fecha:",
    "Queríamos recordarte que tienes los siguientes valores pendientes por cancelar:",
    "Te compartimos el detalle de tus aportes y pagos que aún se encuentran pendientes:",
    "Por favor, revisa tus valores pendientes para estar al día con el grupo:",
    "Te enviamos el recordatorio de tus pagos acumulados por realizar:",
];

const CLOSINGS = [
    "Por favor, recuerda realizar tu pago y registrarlo con la administración. 🙏",
    "Agradecemos tu compromiso con el grupo. Estaremos atentos a tu aviso de pago. ✅",
    "Tu puntualidad ayuda a que el grupo siga creciendo. ¡Muchas gracias! 🙌",
    "No olvides reportar tu transferencia o pago en efectivo a los encargados. 📱",
    "Cualquier duda con los valores, estamos a las órdenes. ¡Saludos! 🤝",
];

const POLICY_REMINDERS = [
    "*Recordatorio:* Los valores por Aporte y Préstamo son de cumplimiento obligatorio hasta la fecha máxima designada. El resto de conceptos no generan multas.",
    "*Nota:* Los pagos de Aportes y Préstamos deben realizarse puntualmente hasta la fecha tope. Los montos de Gestión o Agasajo no aplican recargos.",
    "*Importante:* Aportes y Préstamos son obligatorios y deben cancelarse antes del límite para evitar multas. Los demás valores están exentos de mora.",
    "*Aviso:* La fecha máxima es obligatoria para Aportes y Préstamos. Otros conceptos como Gestión o Agasajo no generan multas si se pagan después.",
];

export default function NotificationModal({ isOpen, onClose, members, fees, groupConfig, currentTime }: NotificationModalProps) {
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [randomSeed, setRandomSeed] = useState(0);

    const getMemberFullName = (m: Member) => {
        return `${m.last_name || ''} ${m.second_last_name || ''} ${m.first_name || ''} ${m.middle_name || ''}`.replace(/\s+/g, ' ').trim();
    };

    const getTypeLabel = (type: string) => {
        switch (type) {
            case 'fee': case 'Cuota': return 'Aporte';
            case 'agasajo': case 'Agasajo': return 'Agasajo';
            case 'adminFee': case 'admin_fee': case 'Gestión': return 'Gestión';
            case 'loan_payment': return 'Préstamo';
            default: return type;
        }
    };

    const membersWithDebts = useMemo(() => {
        // 1. Group ALL pending fees by user_id
        const currentPeriodStr = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;

        const userDebtsMap: Record<string, Fee[]> = {};
        fees.forEach(f => {
            if (f.status !== 'paid' && (f.period || '') <= currentPeriodStr) {
                const pending = Number(f.amount) - Number(f.paid_amount || 0);
                if (pending > 0) {
                    if (!userDebtsMap[f.user_id]) userDebtsMap[f.user_id] = [];
                    userDebtsMap[f.user_id].push(f);
                }
            }
        });

        // 2. Map members to their total debts
        return members.map((m, index) => {
            const pendingFees = userDebtsMap[m.user_id || m.id] || [];
            if (pendingFees.length === 0) return null;

            // Sort pending fees by period
            const sortedPending = [...pendingFees].sort((a, b) => (a.period || '').localeCompare(b.period || ''));

            let total = 0;
            const name = m.first_name || 'Miembro';
            const s = index + randomSeed;
            const greeting = GREETINGS[s % GREETINGS.length].replace('{name}', name);
            const intro = INTROS[s % INTROS.length];
            const closing = CLOSINGS[s % CLOSINGS.length];
            const policy = POLICY_REMINDERS[s % POLICY_REMINDERS.length];

            let message = `*${greeting}*\n\n${intro}\n\n`;

            sortedPending.forEach(f => {
                const pending = Number(f.amount) - Number(f.paid_amount || 0);
                const fine = Number(f.fine_amount || 0);
                const concept = getTypeLabel(f.type);
                const period = f.period ? ` (*${f.period}*)` : '';

                total += pending + fine;
                message += `• ${concept}${period}: $${pending.toFixed(2)}${fine > 0 ? ` (+ $${fine.toFixed(2)} multa)` : ''}\n`;
            });

            message += `\n💰 *Total Pendiente: $${total.toFixed(2)}*\n\n${policy}\n\n${closing}`;

            return {
                id: m.user_id || m.id,
                name: getMemberFullName(m),
                firstName: m.first_name,
                total,
                message,
                count: pendingFees.length,
                phone: m.phone || m.telefono || ''
            };
        })
            .filter((m): m is NonNullable<typeof m> => m !== null)
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [members, fees, randomSeed, currentTime]);

    const handleCopy = async (id: string, text: string) => {
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
            } else {
                // Fallback for insecure contexts (HTTP)
                const textArea = document.createElement("textarea");
                textArea.value = text;
                textArea.style.position = "fixed";
                textArea.style.left = "-9999px";
                textArea.style.top = "-9999px";
                document.body.appendChild(textArea);
                textArea.focus();
                textArea.select();
                try {
                    document.execCommand('copy');
                } catch (err) {
                    console.error('Fallback copy failed', err);
                }
                textArea.remove();
            }
            setCopiedId(id);
            toast.success('Mensaje copiado al portapapeles');
            setTimeout(() => setCopiedId(null), 2000);
        } catch (err) {
            console.error('Error al copiar:', err);
            toast.error('No se pudo copiar el mensaje');
        }
    };

    const handleWhatsApp = (phone: string, message: string) => {
        const cleanPhone = phone.replace(/\D/g, '');
        const encodedMsg = encodeURIComponent(message);
        window.open(`https://wa.me/${cleanPhone}?text=${encodedMsg}`, '_blank');
    };

    const shuffleMessages = () => {
        setRandomSeed(prev => prev + 1);
        toast.info('Mensajes variados');
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-300">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col border border-white/20 animate-in zoom-in-95 duration-200 overflow-hidden">
                {/* Header */}
                <div className="p-6 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-100 flex items-center justify-center text-emerald-600 shadow-sm">
                            <Bell className="w-6 h-6" />
                        </div>
                        <div>
                            <h2 className="text-xl font-black text-slate-800 tracking-tight">Notificaciones de Pago</h2>
                            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mt-0.5">
                                {membersWithDebts.length} socios pendientes • Detalle histórico
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={shuffleMessages}
                            className="p-2 bg-white rounded-xl text-slate-400 hover:text-emerald-600 hover:shadow-sm border border-slate-200 transition-all flex items-center gap-2 text-xs font-bold"
                        >
                            <RefreshCw className="w-4 h-4" />
                            Variar
                        </button>
                        <button
                            onClick={onClose}
                            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-white hover:shadow-sm border border-transparent hover:border-slate-200 transition-all"
                        >
                            <X className="w-6 h-6" />
                        </button>
                    </div>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6 bg-slate-50/30 space-y-4">
                    {membersWithDebts.length === 0 ? (
                        <div className="py-20 text-center text-slate-400">
                            <Calculator className="w-16 h-16 mx-auto mb-4 opacity-20" />
                            <p className="text-lg font-bold">¡Todos al día!</p>
                            <p className="text-sm font-medium">No hay deudas pendientes registradas en el sistema.</p>
                        </div>
                    ) : (
                        membersWithDebts.map((member) => (
                            <div key={member.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden group hover:border-emerald-200 transition-all">
                                <div className="p-4 flex items-center justify-between bg-white border-b border-slate-50">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center border-2 border-white shadow-sm font-black text-slate-500 text-xs text-center leading-none">
                                            {member.name.split(' ').filter(n => n.length > 0).map(n => n[0]).slice(0, 2).join('')}
                                        </div>
                                        <div>
                                            <p className="font-bold text-slate-800 text-sm leading-none">{member.name}</p>
                                            <p className="text-[10px] font-black text-rose-500 uppercase tracking-tighter mt-1">
                                                $ {member.total.toFixed(2)} PENDIENTE • {member.count} RECIBOS
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={() => handleCopy(member.id, member.message)}
                                            className={`p-2 rounded-xl transition-all flex items-center gap-2 text-xs font-bold ${copiedId === member.id
                                                ? 'bg-emerald-50 text-emerald-600'
                                                : 'bg-slate-50 text-slate-400 hover:text-slate-600 hover:bg-slate-100 shadow-sm'
                                                }`}
                                        >
                                            {copiedId === member.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                            {copiedId === member.id ? 'Copiado' : 'Copiar'}
                                        </button>
                                        {member.phone && (
                                            <button
                                                onClick={() => handleWhatsApp(member.phone, member.message)}
                                                className="p-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl transition-all shadow-lg shadow-emerald-200 flex items-center gap-2 text-xs font-bold"
                                            >
                                                <Send className="w-4 h-4" />
                                                Enviar
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <div className="p-4 bg-slate-50/50">
                                    <div className="bg-emerald-50/50 border border-emerald-100/50 rounded-xl p-3 text-[13px] text-slate-600 whitespace-pre-wrap font-medium leading-relaxed italic">
                                        {member.message}
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>

                {/* Footer */}
                <div className="p-6 bg-white border-t border-slate-100 flex items-center justify-between shrink-0">
                    <p className="text-xs text-slate-400 font-medium max-w-[60%]">
                        Los mensajes detallan cada aporte con su periodo correspondiente.
                    </p>
                    <button
                        onClick={onClose}
                        className="px-8 py-3 bg-slate-900 text-white font-black rounded-2xl hover:bg-black transition-all active:scale-95 shadow-xl shadow-slate-200"
                    >
                        CERRAR
                    </button>
                </div>
            </div>
        </div>
    );
}
