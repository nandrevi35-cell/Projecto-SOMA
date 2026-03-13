'use client';

import React, { useState, useMemo } from 'react';
import { X, Bell, User, Copy, Check, Send, ExternalLink, Calculator, RefreshCw, ChevronLeft, ChevronRight, TrendingUp, Calendar } from 'lucide-react';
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

// GENERATION MATRIX COMPONENTS
const MATRIX = {
    structures: [
        "{greeting}. {intro}\n\n{debt_list}\n\n💰 *Total a pagar: {total}*\n\n{policy}\n\n{instruction} {closing}",
        "{greeting}, {intro}\n\n{debt_list}\n\n💰 *Total a pagar: {total}*\n\n{policy}. {instruction} {closing}",
        "{intro} {greeting}.\n\n{debt_list}\n\n💰 *Total acumulado: {total}*\n\n{policy}\n\n{instruction}. {closing}",
        "{greeting}. {intro}\n\n{debt_list}\n\n💰 *Total: {total}*\n\n{policy}. {instruction}",
    ],
    // ... rest of MATRIX (kept as is)
    greetings: [
        "¡Hola {name}! Te saludamos de SOMA 🚀",
        "Hola {name}, esperamos que estés bien. Te escribimos de SOMA 👋",
        "Saludos {name}, un gusto saludarte. Te contactamos de SOMA ✨",
        "Buen día {name}, te escribimos de la administración de SOMA 💼",
        "¡Hola {name}! ¿Cómo vas? Te hablamos desde SOMA 📈",
        "Hola {name}, es un gusto saludarte de parte de SOMA 😊",
        "Estimado {name}, te saludamos desde SOMA 🤝",
        "Hola {name}, te contactamos de SOMA para saludarte 👋",
        "¡Qué tal {name}! Recibe un saludo de parte de SOMA 🌟",
        "Hola {name}, te escribimos de SOMA con la información de este mes 📋",
    ],
    intros: [
        "Te recordamos tus valores pendientes acumulados a la fecha:",
        "Queríamos recordarte que tienes los siguientes valores pendientes por cancelar:",
        "Te compartimos el detalle de tus aportes y pagos que aún se encuentran pendientes:",
        "Por favor, revisa tus valores pendientes para estar al día con el grupo:",
        "Te enviamos el recordatorio de tus pagos acumulados por realizar:",
        "Adjuntamos el detalle de tus obligaciones pendientes según el registro actual:",
        "Te hacemos llegar el resumen de tus valores por cubrir en el grupo:",
        "Aquí tienes el desglose de tus pagos pendientes para tu revisión:",
        "Te enviamos esta información para que puedas estar al tanto de tus aportes:",
        "Es importante recordarte los valores que constan como pendientes a tu nombre:",
    ],
    policies: [
        "*Aviso:* Los Aportes y Préstamos son de cumplimiento obligatorio hasta la fecha máxima designada. Otros rubros no generan multas.",
        "*Recordatorio:* La fecha límite es obligatoria para Aportes y Préstamos. Los demás valores no aplican recargos.",
        "*Nota:* Solo los Aportes y Préstamos tienen fecha tope obligatoria. Gestión o Agasajo no generan mora.",
        "*Importante:* Aportes y Préstamos deben pagarse puntualmente para evitar multas. Los demás valores están exentos.",
        "*Regla:* Los valores por Aporte y Préstamo son obligatorios hasta la fecha designada. El resto no genera multas.",
        "*Información:* No olvides que Aportes y Préstamos tienen prioridad y fecha tope obligatoria. Otros no tienen multa.",
        "*Atención:* Los pagos de Aportes/Préstamos son obligatorios por fecha. Otros conceptos no cargan multa.",
        "*Dato:* La puntualidad es obligatoria en Aportes y Préstamos. Gestión/Agasajo no generan recargos por mora.",
    ],
    instructions: [
        "Por favor, recuerda realizar tu pago y reportarlo a la administración.",
        "Agradecemos tu compromiso. Estaremos atentos a tu aviso de pago.",
        "No olvides reportar tu transferencia o pago en efectivo a los encargados.",
        "Cualquier duda con los valores, estamos a las órdenes.",
        "Tu puntualidad ayuda al grupo. Por favor reporta tu pago al realizarlo.",
        "Favor confirmar tu pago con el administrador una vez realizado.",
        "Quedamos atentos a tu reporte de pago para actualizar el sistema.",
    ],
    closings: [
        "¡Muchas gracias! 🙌",
        "¡Saludos! 🤝",
        "¡Muchas gracias por tu apoyo! ✨",
        "¡Bonito día! ☀️",
        "SOMA.",
        "Cordialmente.",
        "¡Un saludo! ✅",
    ]
};

export default function NotificationModal({ isOpen, onClose, members, fees, groupConfig, currentTime }: NotificationModalProps) {
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [randomSeed, setRandomSeed] = useState(0);

    // Generate a range of months for selection
    const availableMonths = useMemo(() => {
        const months = [];
        const start = new Date(currentTime);
        start.setMonth(start.getMonth() - 12); // Last 12 months

        for (let i = 0; i <= 15; i++) {
            const d = new Date(start);
            d.setMonth(d.getMonth() + i);
            const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

            // Format "Marzo De 2026"
            const label = d.toLocaleString('es-ES', { month: 'long', year: 'numeric' })
                .replace(/^\w/, c => c.toUpperCase())
                .replace(' de ', ' De ');

            // Format "15 mar 2026" (using 15th as standard)
            const dueLabel = `15 ${d.toLocaleString('es-ES', { month: 'short' })} ${d.getFullYear()}`;

            months.push({
                label,
                value: val,
                dueLabel,
                date: new Date(d)
            });
        }
        return months;
    }, [currentTime]);

    const [selectedMonthIndex, setSelectedMonthIndex] = useState(() => {
        const currentVal = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;
        const idx = availableMonths.findIndex(m => m.value === currentVal);
        return idx !== -1 ? idx : 12; // Default to current or index 12
    });

    const selectedMonthObj = availableMonths[selectedMonthIndex];
    const selectedMonth = selectedMonthObj.value;

    const handlePrevMonth = () => {
        if (selectedMonthIndex > 0) setSelectedMonthIndex(prev => prev - 1);
    };

    const handleNextMonth = () => {
        if (selectedMonthIndex < availableMonths.length - 1) setSelectedMonthIndex(prev => prev + 1);
    };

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
        const userDebtsMap: Record<string, Fee[]> = {};
        fees.forEach(f => {
            // Filter by the SELECTED month
            if (f.status !== 'paid' && (f.period || '') <= selectedMonth) {
                const pending = Number(f.amount) - Number(f.paid_amount || 0);
                if (pending > 0) {
                    if (!userDebtsMap[f.user_id]) userDebtsMap[f.user_id] = [];
                    userDebtsMap[f.user_id].push(f);
                }
            }
        });

        return members.map((m, index) => {
            const pendingFees = userDebtsMap[m.user_id || m.id] || [];
            if (pendingFees.length === 0) return null;

            const sortedPending = [...pendingFees].sort((a, b) => (a.period || '').localeCompare(b.period || ''));

            let total = 0;
            const firstName = m.first_name || 'Miembro';

            // Generate seed for this member to ensure variety (incorporating month into the seed)
            const monthSeed = selectedMonth.split('-').reduce((acc, val) => acc + Number(val), 0);
            const s = index + randomSeed + monthSeed;

            // Build debt list
            let debtList = "";
            sortedPending.forEach(f => {
                const pending = Number(f.amount) - Number(f.paid_amount || 0);
                const fine = Number(f.fine_amount || 0);
                const concept = getTypeLabel(f.type);

                // Show due date for all items (as requested for maximum clarity)
                let dueDateInfo = "";
                if (f.due_date) {
                    try {
                        const dateParts = f.due_date.split('T')[0].split('-');
                        if (dateParts.length === 3) {
                            dueDateInfo = ` *(Límite: ${dateParts[2]}/${dateParts[1]}/${dateParts[0]})*`;
                        }
                    } catch (e) {
                        console.error("Error formatting due_date", e);
                    }
                }

                total += pending + fine;
                debtList += `• ${concept}: $${pending.toFixed(2)}${dueDateInfo}${fine > 0 ? ` (+ $${fine.toFixed(2)} multa)` : ''}\n`;
            });

            // PICK FROM MATRIX (using seed)
            const structure = MATRIX.structures[s % MATRIX.structures.length];
            const greeting = MATRIX.greetings[s % MATRIX.greetings.length].replace('{name}', firstName);
            const intro = MATRIX.intros[s % MATRIX.intros.length];
            const policy = MATRIX.policies[s % MATRIX.policies.length];
            const instruction = MATRIX.instructions[s % MATRIX.instructions.length];
            const closing = MATRIX.closings[s % MATRIX.closings.length];

            // RENDER MESSAGE
            const formattedTotal = `$${total.toFixed(2)}`;
            const message = structure
                .replace(/{greeting}/g, greeting)
                .replace(/{intro}/g, intro)
                .replace(/{debt_list}/g, debtList.trim())
                .replace(/{total}/g, formattedTotal)
                .replace(/{policy}/g, policy)
                .replace(/{instruction}/g, instruction)
                .replace(/{closing}/g, closing)
                .trim();

            return {
                id: m.user_id || m.id,
                name: getMemberFullName(m),
                firstName,
                total,
                message,
                count: pendingFees.length,
                phone: m.phone || m.telefono || ''
            };
        })
            .filter((m): m is NonNullable<typeof m> => m !== null)
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [members, fees, randomSeed, selectedMonth]);

    const handleCopy = async (id: string, text: string) => {
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
            } else {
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
                                {membersWithDebts.length} socios pendientes • Alta Variabilidad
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

                {/* Month Selector Carousel */}
                <div className="px-6 py-4 bg-white border-b border-slate-100 shrink-0">
                    <div className="flex items-center justify-between max-w-sm mx-auto relative group">
                        <button
                            onClick={handlePrevMonth}
                            disabled={selectedMonthIndex === 0}
                            className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition-all disabled:opacity-20 active:scale-90"
                        >
                            <ChevronLeft className="w-6 h-6" />
                        </button>

                        <div className="flex flex-col items-center text-center animate-in fade-in slide-in-from-bottom-1 duration-300" key={selectedMonth}>
                            <div className="flex items-center gap-2.5 text-slate-800">
                                <div className="p-1.5 bg-emerald-50 rounded-lg">
                                    <Calendar className="w-4 h-4 text-emerald-600" />
                                </div>
                                <span className="text-md font-black tracking-tight leading-none">{selectedMonthObj.label}</span>
                            </div>
                            <div className="mt-1.5 flex items-center justify-center">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap bg-slate-50 px-2 py-0.5 rounded-full border border-slate-100">
                                    Vencimiento: <span className="text-slate-500">{selectedMonthObj.dueLabel}</span>
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-1">
                            <div className="w-8 h-8 flex items-center justify-center text-slate-200">
                                <TrendingUp className="w-4 h-4" />
                            </div>
                            <button
                                onClick={handleNextMonth}
                                disabled={selectedMonthIndex === availableMonths.length - 1}
                                className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition-all disabled:opacity-20 active:scale-90"
                            >
                                <ChevronRight className="w-6 h-6" />
                            </button>
                        </div>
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
