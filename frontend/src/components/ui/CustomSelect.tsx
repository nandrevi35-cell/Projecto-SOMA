import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';

interface CustomSelectProps {
    value: string;
    onChange: (value: string) => void;
    options: { label: string; value: string | number; icon?: React.ReactNode }[];
    placeholder?: string;
    label?: string;
    disabled?: boolean;
}

export default function CustomSelect({ value, onChange, options, placeholder = "Seleccionar...", label, disabled }: CustomSelectProps) {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    const selectedOption = options.find(opt => String(opt.value) === String(value));

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleSelect = (val: string | number) => {
        if (disabled) return;
        onChange(String(val));
        setIsOpen(false);
    };

    return (
        <div className="relative" ref={containerRef}>
            {label && (
                <div className="min-h-[1.75rem] flex items-end mb-1.5">
                    <label className="block text-xs uppercase tracking-wider font-bold text-slate-500">{label}</label>
                </div>
            )}

            <button
                type="button"
                onClick={() => !disabled && setIsOpen(!isOpen)}
                className={`w-full px-5 py-4 bg-slate-50 border-transparent rounded-2xl flex items-center justify-between transition-all duration-300 group
                    ${isOpen
                        ? 'bg-white shadow-xl shadow-slate-200/50 ring-4 ring-slate-100'
                        : 'hover:bg-slate-100 hover:scale-[1.01] active:scale-[0.99]'
                    }
                    ${disabled ? 'opacity-50 cursor-not-allowed bg-slate-50' : 'cursor-pointer'}
                `}
            >
                <div className="flex items-center gap-3 text-left truncate">
                    {selectedOption?.icon && (
                        <div className={`text-slate-400 group-hover:text-slate-600 transition-colors ${isOpen ? 'text-emerald-500' : ''}`}>
                            {selectedOption.icon}
                        </div>
                    )}
                    <span className={`block truncate ${selectedOption ? 'text-slate-800 font-bold text-sm' : 'text-slate-400 font-medium'}`}>
                        {selectedOption ? selectedOption.label : placeholder}
                    </span>
                </div>
                <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 ${isOpen ? 'bg-slate-100 rotate-180' : 'bg-white group-hover:bg-slate-200'}`}>
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-colors ${isOpen ? 'text-slate-800' : ''}`} />
                </div>
            </button>

            {/* Dropdown Menu - Fixed position to avoid overflow clipping */}
            {isOpen && (
                <div
                    className="fixed z-[9999] bg-white rounded-2xl shadow-2xl shadow-slate-300/50 border border-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                    style={{
                        width: containerRef.current?.getBoundingClientRect().width,
                        top: (containerRef.current?.getBoundingClientRect().bottom || 0) + 8,
                        left: containerRef.current?.getBoundingClientRect().left,
                    }}
                >
                    <div className="max-h-64 overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-slate-200 scrollbar-track-transparent">
                        {options.map((opt) => {
                            const isSelected = String(opt.value) === String(value);
                            return (
                                <div
                                    key={opt.value}
                                    onClick={() => handleSelect(opt.value)}
                                    className={`
                                        px-4 py-3 flex items-center justify-between cursor-pointer transition-all rounded-xl mb-1 last:mb-0
                                        ${isSelected
                                            ? 'bg-emerald-50 text-emerald-800 font-bold'
                                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium hover:pl-5'
                                        }
                                    `}
                                >
                                    <div className="flex items-center gap-3">
                                        {opt.icon}
                                        <span className="text-sm">{opt.label}</span>
                                    </div>
                                    {isSelected && <Check className="w-4 h-4 text-emerald-600" />}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}
