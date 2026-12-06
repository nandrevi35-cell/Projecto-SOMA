"use client";

import React, { useState, useEffect } from 'react';
import { X, Save, Building2, User, Phone, CreditCard, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { Member } from '@/app/admin/groups/[slug]/types';

interface MemberEditModalProps {
    isOpen: boolean;
    onClose: () => void;
    member: Member | null;
    onSave: (userId: string, memberData: any) => Promise<void>;
}

export default function MemberEditModal({ isOpen, onClose, member, onSave }: MemberEditModalProps) {
    const [saving, setSaving] = useState(false);
    const [memberForm, setMemberForm] = useState({
        first_name: '',
        middle_name: '',
        last_name: '',
        second_last_name: '',
        cedula: '',
        email: '',
        telefono: '',
        fecha_nacimiento: ''
    });


    useEffect(() => {
        if (member && isOpen) {
            setMemberForm({
                first_name: member.first_name || '',
                middle_name: member.middle_name || '',
                last_name: member.last_name || '',
                second_last_name: member.second_last_name || '',
                cedula: member.cedula || '',
                email: member.email || '',
                telefono: member.telefono || '',
                fecha_nacimiento: member.fecha_nacimiento ? member.fecha_nacimiento.split('T')[0] : ''
            });
        }
    }, [member, isOpen]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!member) return;
        setSaving(true);
        try {
            await onSave(member.user_id || member.id, memberForm);
            onClose();
        } catch (error) {
            console.error(error);
        } finally {
            setSaving(false);
        }
    };

    if (!isOpen || !member) return null;

    return (
        <AnimatePresence>
            <div className="fixed inset-0 z-50 flex items-center justify-center sm:p-4">
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                    className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
                />

                <motion.div
                    initial={{ scale: 0.95, opacity: 0, y: 20 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    exit={{ scale: 0.95, opacity: 0, y: 20 }}
                    className="relative z-10 flex h-[100dvh] w-full flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-3xl"
                >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/50 p-4 sm:p-6">
                        <div className="min-w-0">
                            <h3 className="text-lg font-black tracking-tighter text-slate-900 sm:text-xl">Editar Información de Miembro</h3>
                            <p className="text-sm text-slate-500 font-medium">Actualiza datos personales y cuenta bancaria de {member.first_name.toLowerCase().replace(/\b\w/g, s => s.toUpperCase())}</p>
                        </div>
                        <button
                            onClick={onClose}
                            aria-label="Cerrar"
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    <form onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-8 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-8">
                        {/* Personal Information */}
                        <section className="space-y-4">
                            <div className="flex items-center gap-2 text-emerald-600 mb-2">
                                <User className="w-5 h-5" />
                                <h4 className="font-black uppercase tracking-widest text-[10px]">Información Personal</h4>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 px-1">Primer Nombre</label>
                                    <input
                                        required
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-sm font-bold text-slate-900"
                                        value={memberForm.first_name}
                                        onChange={e => setMemberForm({ ...memberForm, first_name: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 px-1">Segundo Nombre</label>
                                    <input
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-sm font-bold text-slate-900"
                                        value={memberForm.middle_name}
                                        onChange={e => setMemberForm({ ...memberForm, middle_name: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 px-1">Primer Apellido</label>
                                    <input
                                        required
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-sm font-bold text-slate-900"
                                        value={memberForm.last_name}
                                        onChange={e => setMemberForm({ ...memberForm, last_name: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 px-1">Segundo Apellido</label>
                                    <input
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-sm font-bold text-slate-900"
                                        value={memberForm.second_last_name}
                                        onChange={e => setMemberForm({ ...memberForm, second_last_name: e.target.value })}
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 px-1">Cédula</label>
                                    <input
                                        required
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-sm font-black text-slate-900 font-mono"
                                        value={memberForm.cedula}
                                        onChange={e => setMemberForm({ ...memberForm, cedula: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 px-1">Fecha de Nacimiento</label>
                                    <input
                                        type="date"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-sm font-bold text-slate-900"
                                        value={memberForm.fecha_nacimiento}
                                        onChange={e => setMemberForm({ ...memberForm, fecha_nacimiento: e.target.value })}
                                    />
                                </div>
                            </div>
                        </section>

                        {/* Contact */}
                        <section className="space-y-4 pt-4 border-t border-slate-100">
                            <div className="flex items-center gap-2 text-blue-600 mb-2">
                                <Phone className="w-5 h-5" />
                                <h4 className="font-black uppercase tracking-widest text-[10px]">Contacto</h4>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 px-1">Email</label>
                                    <input
                                        type="email"
                                        required
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-sm font-bold text-slate-900"
                                        value={memberForm.email}
                                        onChange={e => setMemberForm({ ...memberForm, email: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 px-1">Teléfono</label>
                                    <input
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-sm font-bold text-slate-900"
                                        value={memberForm.telefono}
                                        onChange={e => setMemberForm({ ...memberForm, telefono: e.target.value })}
                                    />
                                </div>
                            </div>
                        </section>


                        <div className="pt-4">
                            <button
                                type="submit"
                                disabled={saving}
                                className="w-full py-4 bg-slate-900 hover:bg-black text-white font-black uppercase tracking-widest rounded-2xl transition-all shadow-xl shadow-slate-900/20 flex items-center justify-center gap-2 group active:scale-95"
                            >
                                {saving ? <RefreshCw className="w-5 h-5 animate-spin" /> : (
                                    <>
                                        <Save className="w-5 h-5 group-hover:scale-110 transition-transform" />
                                        Guardar Todos los Cambios
                                    </>
                                )}
                            </button>
                        </div>
                    </form>
                </motion.div>
            </div>
        </AnimatePresence>
    );
}
