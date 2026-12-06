"use client";

import React, { useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { CheckCircle, AlertCircle, X } from 'lucide-react';

export type ToastType = 'success' | 'error';

interface ToastProps {
    message: string | null;
    type: ToastType;
    onClose: () => void;
    duration?: number; // Auto-close duration in ms (default 3000)
}

export default function Toast({ message, type, onClose, duration = 3000 }: ToastProps) {
    const timerRef = useRef<NodeJS.Timeout | null>(null);

    // Stable close handler
    const handleClose = useCallback(() => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        onClose();
    }, [onClose]);

    useEffect(() => {
        // Clear any existing timer
        if (timerRef.current) {
            clearTimeout(timerRef.current);
        }

        // Set new timer if message exists
        if (message) {
            timerRef.current = setTimeout(handleClose, duration);
        }

        // Cleanup on unmount or message change
        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
        };
    }, [message, duration, handleClose]);

    return (
        <AnimatePresence mode="wait">
            {message && (
                <motion.div
                    key={message} // Key ensures animation triggers on message change
                    initial={{ opacity: 0, y: 50, x: '-50%' }}
                    animate={{ opacity: 1, y: 0, x: '-50%' }}
                    exit={{ opacity: 0, y: 50, x: '-50%' }}
                    transition={{ duration: 0.2 }}
                    className="fixed bottom-6 left-1/2 z-[70] flex items-center gap-3 px-5 py-3 rounded-full shadow-2xl backdrop-blur-md border"
                    style={{
                        backgroundColor: '#fff',
                        borderColor: type === 'success' ? '#10b981' : '#ef4444',
                    }}
                >
                    {type === 'success' ? (
                        <div className="bg-emerald-100 p-1.5 rounded-full"><CheckCircle className="w-4 h-4 text-emerald-600" /></div>
                    ) : (
                        <div className="bg-red-100 p-1.5 rounded-full"><AlertCircle className="w-4 h-4 text-red-600" /></div>
                    )}
                    <span className={`text-sm font-bold ${type === 'success' ? 'text-emerald-900' : 'text-red-900'}`}>{message}</span>
                    <button onClick={handleClose} className="ml-1 text-slate-400 hover:text-slate-600 transition-colors">
                        <X className="w-4 h-4" />
                    </button>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
