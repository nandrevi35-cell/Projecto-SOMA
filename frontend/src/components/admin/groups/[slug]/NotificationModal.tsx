'use client';

import React, { useState, useMemo } from 'react';
import { X, Bell, User, Copy, Check, Send, ExternalLink, Calculator } from 'lucide-react';
import { Member } from '@/app/admin/groups/[slug]/types';
import { toast } from 'sonner';

interface NotificationModalProps {
    isOpen: boolean;
    onClose: () => void;
    members: Member[];
    currentTime: Date;
}

export default function NotificationModal({ isOpen, onClose, members, currentTime }: NotificationModalProps) {
    const [copiedId, setCopiedId] = useState<string | null>(null);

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
        return members.map(m => {
            const charges = Object.values(m.charges || {});
            const pendingCharges = charges.filter(c => c.status !== 'paid' && (Number(c.amount) + Number(c.fine || 0) - Number(c.paid_amount || 0)) > 0);

            if (pendingCharges.length === 0) return null;

            const total = pendingCharges.reduce((acc, c) => {
                const pending = Number(c.amount) - Number(c.paid_amount || 0);
                const fine = Number(c.fine || 0);
                return acc + pending + fine;
            }, 0);

            // Generate message
            const name = m.first_name || 'Miembro';
            let message = `*Hola ${name}, te saludamos de SOMA.* 🚀\n\nTe recordamos tus valores pendientes acumulados:\n\n`;

            pendingCharges.forEach(c => {
                const pending = Number(c.amount) - Number(c.paid_amount || 0);
                const fine = Number(c.fine || 0);
                const concept = getTypeLabel(c.type);
                const period = c.period ? ` (${c.period})` : '';
                message += `• *${concept}${period}*: $${pending.toFixed(2)}${fine > 0 ? ` (+ $${fine.toFixed(2)} multa)` : ''}\n`;
            });

            message += `\n💰 *Total Pendiente: $${total.toFixed(2)}*\n\nPor favor, recuerda realizar tu pago y registrarlo en la plataforma. 🙏`;

            return {
                id: m.user_id || m.id,
                name: getMemberFullName(m),
                firstName: m.first_name,
                total,
                message,
                count: pendingCharges.length,
                phone: m.phone || ''
            };
        })
            .filter((m): m is NonNullable<typeof m> => m !== null)
            .sort((a, b) => b.total - a.total);
    }, [members]);

    const handleCopy = (id: string, text: string) => {
        navigator.clipboard.writeText(text);
        setCopiedId(id);
        toast.success('Mensaje copiado al portapapeles');
        setTimeout(() => setCopiedId(null), 2000);
    };

    const handleWhatsApp = (phone: string, message: string) => {
        const cleanPhone = phone.replace(/\D/g, '');
        const encodedMsg = encodeURIComponent(message);
        window.open(`https://wa.me/${cleanPhone}?text=${encodedMsg}`, '_blank');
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
                                {membersWithDebts.length} miembros con deuda total: ${membersWithDebts.reduce((a, b) => a + b.total, 0).toFixed(2)}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-white hover:shadow-sm border border-transparent hover:border-slate-200 transition-all"
                    >
                        <X className="w-6 h-6" />
                    </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6 bg-slate-50/30 space-y-4">
                    {membersWithDebts.length === 0 ? (
                        <div className="py-20 text-center text-slate-400">
                            <Calculator className="w-16 h-16 mx-auto mb-4 opacity-20" />
                            <p className="text-lg font-bold">¡Todos al día!</p>
                            <p className="text-sm font-medium">No hay miembros con deudas pendientes actualmente.</p>
                        </div>
                    ) : (
                        membersWithDebts.map((member) => (
                            <div key={member.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden group hover:border-emerald-200 transition-all">
                                <div className="p-4 flex items-center justify-between bg-white border-b border-slate-50">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center border-2 border-white shadow-sm font-black text-slate-500 text-xs">
                                            {member.name.split(' ').map(n => n[0]).slice(0, 2).join('')}
                                        </div>
                                        <div>
                                            <p className="font-bold text-slate-800 text-sm leading-none">{member.name}</p>
                                            <p className="text-[10px] font-black text-rose-500 uppercase tracking-tighter mt-1">
                                                $ {member.total.toFixed(2)} PENDIENTE • {member.count} CONCEPTOS
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={() => handleCopy(member.id, member.message)}
                                            className={`p-2 rounded-xl transition-all flex items-center gap-2 text-xs font-bold ${copiedId === member.id
                                                    ? 'bg-emerald-50 text-emerald-600'
                                                    : 'bg-slate-50 text-slate-400 hover:text-slate-600 hover:bg-slate-100'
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
                        Los mensajes incluyen capital, interés y multas pendientes acumuladas hasta la fecha.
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
