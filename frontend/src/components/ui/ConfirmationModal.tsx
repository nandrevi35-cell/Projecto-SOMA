"use client";

import React from 'react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { AlertTriangle, CheckCircle, X } from 'lucide-react';

interface ConfirmationModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    message: string;
    type?: 'danger' | 'error' | 'info' | 'success';
    confirmText?: string;
    cancelText?: string;
    loading?: boolean;
}

export default function ConfirmationModal({
    isOpen, onClose, onConfirm, title, message, type = 'info', confirmText = 'Confirmar', cancelText = 'Cancelar', loading = false
}: ConfirmationModalProps) {
    if (!isOpen) return null;

    // Map 'error' to 'danger' for styling consistency
    const effectiveType = type === 'error' ? 'danger' : type;

    const colors = {
        danger: 'bg-red-600 hover:bg-red-700 text-white',
        info: 'bg-slate-900 hover:bg-slate-800 text-white',
        success: 'bg-emerald-600 hover:bg-emerald-700 text-white'
    };

    const icons = {
        danger: <AlertTriangle className="w-12 h-12 text-red-500 bg-red-100 p-2 rounded-full mb-4 mx-auto" />,
        info: <AlertTriangle className="w-12 h-12 text-blue-500 bg-blue-100 p-2 rounded-full mb-4 mx-auto" />,
        success: <CheckCircle className="w-12 h-12 text-emerald-500 bg-emerald-100 p-2 rounded-full mb-4 mx-auto" />
    };

    return (
        <AnimatePresence>
            <div className="soma-sheet fixed inset-0 z-[60] flex items-center justify-center p-4">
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
                    className="relative w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6 text-center z-10"
                >
                    <button onClick={onClose} className="absolute top-4 right-4 text-slate-400 hover:text-slate-600">
                        <X className="w-5 h-5" />
                    </button>

                    {icons[effectiveType]}

                    <h3 className="text-lg font-bold text-slate-900 mb-2">{title}</h3>
                    <p className="text-slate-500 text-sm mb-6">{message}</p>

                    <div className="flex gap-3">
                        <button
                            onClick={onClose}
                            disabled={loading}
                            className="flex-1 py-2.5 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200 transition-colors disabled:opacity-50"
                        >
                            {cancelText}
                        </button>
                        <button
                            onClick={onConfirm}
                            disabled={loading}
                            className={`flex-1 py-2.5 font-bold rounded-xl transition-colors shadow-lg disabled:opacity-50 flex items-center justify-center gap-2 ${colors[effectiveType]}`}
                        >
                            {loading ? 'Procesando...' : confirmText}
                        </button>
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>
    );
}
