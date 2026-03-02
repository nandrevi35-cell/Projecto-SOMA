"use client";

import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';

interface CustomDatePickerProps {
    type: 'day' | 'month' | 'year';
    value: string;
    onChange: (val: string) => void;
}

export default function CustomDatePicker({ type, value, onChange }: CustomDatePickerProps) {
    const [isOpen, setIsOpen] = useState(false);
    const pickerRef = useRef<HTMLDivElement>(null);

    // Close on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const years = Array.from({ length: 100 }, (_, i) => String(2025 - i));
    const days = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));

    const getLabel = () => {
        if (!value) return type === 'day' ? 'Día' : type === 'month' ? 'Mes' : 'Año';
        if (type === 'month') return months[parseInt(value) - 1] || value;
        return value;
    };

    return (
        <div className="relative" ref={pickerRef}>
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className={`w-full px-3 py-3 bg-white border rounded-xl flex items-center justify-between transition-all outline-none
                    ${isOpen ? 'border-emerald-500 ring-4 ring-emerald-500/10' : 'border-slate-200 hover:border-emerald-400'}`}
            >
                <span className={`text-sm font-medium ${value ? 'text-slate-800' : 'text-slate-400'}`}>
                    {getLabel()}
                </span>
                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div className="absolute z-50 mt-2 bg-white border border-slate-200 rounded-xl shadow-xl w-full max-h-60 overflow-hidden flex flex-col min-w-[140px] left-0">

                    {/* Content based on type */}
                    <div className="overflow-y-auto p-2 scrollbar-hide">
                        {type === 'day' && (
                            <div className="grid grid-cols-5 gap-1">
                                {days.map(d => (
                                    <button
                                        key={d}
                                        onClick={() => { onChange(d); setIsOpen(false); }}
                                        className={`p-2 rounded-lg text-sm font-medium hover:bg-emerald-50 text-center
                                            ${value === d ? 'bg-emerald-100 text-emerald-700' : 'text-slate-600'}`}
                                    >
                                        {Number(d)}
                                    </button>
                                ))}
                            </div>
                        )}

                        {type === 'month' && (
                            <div className="grid grid-cols-1 gap-1">
                                {months.map((m, i) => {
                                    const val = String(i + 1).padStart(2, '0');
                                    return (
                                        <button
                                            key={m}
                                            onClick={() => { onChange(val); setIsOpen(false); }}
                                            className={`p-2 rounded-lg text-sm font-medium hover:bg-emerald-50 text-left px-4
                                                ${value === val ? 'bg-emerald-100 text-emerald-700' : 'text-slate-600'}`}
                                        >
                                            {m}
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        {type === 'year' && (
                            <div className="flex flex-col gap-1">
                                {years.map(y => (
                                    <button
                                        key={y}
                                        onClick={() => { onChange(y); setIsOpen(false); }}
                                        className={`p-2 rounded-lg text-sm font-medium hover:bg-emerald-50 text-left px-4
                                            ${value === y ? 'bg-emerald-100 text-emerald-700' : 'text-slate-600'}`}
                                    >
                                        {y}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
