"use client";

import React, { useState, useRef, useEffect } from 'react';
import { Clock, ChevronDown } from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';

interface PremiumTimeInputProps {
    value: string; // Expected format: HH:MM
    onChange: (time: string) => void;
    label?: string;
}

export default function PremiumTimeInput({ value, onChange, label }: PremiumTimeInputProps) {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    // Initial parsing
    const [hours, setHours] = useState(value ? parseInt(value.split(':')[0]) : 12);
    const [minutes, setMinutes] = useState(value ? parseInt(value.split(':')[1]) : 0);

    useEffect(() => {
        if (value) {
            setHours(parseInt(value.split(':')[0]));
            setMinutes(parseInt(value.split(':')[1]));
        }
    }, [value]);

    // Close on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const hoursList = Array.from({ length: 24 }, (_, i) => i);
    const minutesList = Array.from({ length: 12 }, (_, i) => i * 5); // 0, 5, 10, ... 55

    const handleTimeChange = (h: number, m: number) => {
        setHours(h);
        setMinutes(m);
        const formattedH = h.toString().padStart(2, '0');
        const formattedM = m.toString().padStart(2, '0');
        onChange(`${formattedH}:${formattedM}`);
    };

    const setNow = () => {
        const now = new Date();
        handleTimeChange(now.getHours(), now.getMinutes());
        setIsOpen(false);
    };

    const displayValue = value || '--:--';

    return (
        <div className="relative font-sans" ref={containerRef}>
            {label && (
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">
                    {label}
                </label>
            )}

            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className={`w-full bg-slate-50 border rounded-2xl px-5 py-4 flex items-center justify-between transition-all outline-none group
                    ${isOpen
                        ? 'border-emerald-500 ring-4 ring-emerald-500/10 bg-white'
                        : 'border-slate-200 hover:border-emerald-400 hover:bg-white'
                    }`}
            >
                <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-xl transition-colors ${isOpen ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-200 text-slate-500 group-hover:bg-emerald-50 group-hover:text-emerald-500'}`}>
                        <Clock className="w-5 h-5" />
                    </div>
                    <span className={`text-sm font-bold font-mono ${value ? 'text-slate-900' : 'text-slate-400'}`}>
                        {displayValue}
                    </span>
                </div>
                <ChevronDown className={`w-5 h-5 text-slate-400 transition-transform duration-300 ${isOpen ? 'rotate-180 text-emerald-500' : ''}`} />
            </button>

            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        transition={{ duration: 0.2 }}
                        className="absolute z-50 mt-3 w-full bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden p-5 flex flex-col gap-4"
                    >
                        <div className="grid grid-cols-2 gap-4 h-64">
                            {/* Hours Column */}
                            <div className="flex flex-col gap-2 overflow-y-auto pr-1 scrollbar-thin scrollbar-thumb-slate-200 scrollbar-track-transparent">
                                <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider text-center sticky top-0 bg-white py-1 z-10">
                                    Hora
                                </div>
                                <div className="grid grid-cols-1 gap-1">
                                    {hoursList.map(h => (
                                        <button
                                            key={h}
                                            onClick={() => handleTimeChange(h, minutes)}
                                            className={`py-2 px-1 rounded-xl text-xs font-bold transition-all ${h === hours
                                                ? 'bg-slate-900 text-white shadow-lg shadow-slate-900/20'
                                                : 'text-slate-600 hover:bg-slate-100'
                                                }`}
                                        >
                                            {h.toString().padStart(2, '0')}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Minutes Column */}
                            <div className="flex flex-col gap-2 overflow-y-auto pl-1 scrollbar-thin scrollbar-thumb-slate-200 scrollbar-track-transparent border-l border-slate-100">
                                <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider text-center sticky top-0 bg-white py-1 z-10">
                                    Minutos
                                </div>
                                <div className="grid grid-cols-1 gap-1">
                                    {minutesList.map(m => (
                                        <button
                                            key={m}
                                            onClick={() => handleTimeChange(hours, m)}
                                            className={`py-2 px-1 rounded-xl text-xs font-bold transition-all ${m === minutes
                                                ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20'
                                                : 'text-slate-600 hover:bg-slate-100'
                                                }`}
                                        >
                                            {m.toString().padStart(2, '0')}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="pt-4 border-t border-slate-100 flex justify-center">
                            <button
                                onClick={setNow}
                                className="text-xs font-bold text-emerald-600 hover:text-emerald-700 py-1 px-3 rounded-lg hover:bg-emerald-50 transition-colors"
                            >
                                Ahora (Sistema)
                            </button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
