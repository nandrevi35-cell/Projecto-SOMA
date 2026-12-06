"use client";

import React, { useState, useRef, useEffect } from 'react';
import { format, addMonths, subMonths, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isSameDay, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';

interface PremiumDatePickerProps {
    value: string; // Expected format: YYYY-MM-DD
    onChange: (date: string) => void;
    label?: string;
}

export default function PremiumDatePicker({ value, onChange, label }: PremiumDatePickerProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [currentMonth, setCurrentMonth] = useState(value ? parseISO(value) : new Date());
    const containerRef = useRef<HTMLDivElement>(null);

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

    // Calendar Navigation
    const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));
    const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));

    // Calendar Generation
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart, { weekStartsOn: 1 }); // Start on Monday
    const endDate = endOfWeek(monthEnd, { weekStartsOn: 1 });

    const calendarDays = eachDayOfInterval({
        start: startDate,
        end: endDate,
    });

    const weekDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

    const handleDayClick = (day: Date) => {
        onChange(format(day, 'yyyy-MM-dd'));
        setIsOpen(false);
    };

    // Format display value
    const displayValue = value
        ? format(parseISO(value), "d 'de' MMMM, yyyy", { locale: es })
        : 'Seleccionar fecha';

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
                        <CalendarIcon className="w-5 h-5" />
                    </div>
                    <span className={`text-sm font-bold capitalize ${value ? 'text-slate-900' : 'text-slate-400'}`}>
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
                        className="absolute z-50 mt-3 w-full bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden p-5"
                    >
                        {/* Header */}
                        <div className="flex items-center justify-between mb-4">
                            <button
                                onClick={prevMonth}
                                className="p-2 hover:bg-slate-100 rounded-xl text-slate-500 transition-colors"
                            >
                                <ChevronLeft className="w-5 h-5" />
                            </button>
                            <h3 className="text-slate-800 font-black capitalize text-lg">
                                {format(currentMonth, 'MMMM yyyy', { locale: es })}
                            </h3>
                            <button
                                onClick={nextMonth}
                                className="p-2 hover:bg-slate-100 rounded-xl text-slate-500 transition-colors"
                            >
                                <ChevronRight className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Week Days */}
                        <div className="grid grid-cols-7 mb-2">
                            {weekDays.map(day => (
                                <div key={day} className="text-center text-[10px] font-black text-slate-400 uppercase tracking-wider py-2">
                                    {day}
                                </div>
                            ))}
                        </div>

                        {/* Calendar Grid */}
                        <div className="grid grid-cols-7 gap-1">
                            {calendarDays.map((day, idx) => {
                                const isSelected = value ? isSameDay(day, parseISO(value)) : false;
                                const isCurrentMonth = isSameMonth(day, currentMonth);
                                const isToday = isSameDay(day, new Date());

                                return (
                                    <button
                                        key={idx}
                                        onClick={() => handleDayClick(day)}
                                        className={`
                                            aspect-square rounded-xl flex items-center justify-center text-sm font-bold transition-all relative
                                            ${!isCurrentMonth ? 'text-slate-300' : ''}
                                            ${isSelected
                                                ? 'bg-slate-900 text-white shadow-lg shadow-slate-900/20 scale-105'
                                                : 'text-slate-700 hover:bg-slate-100'
                                            }
                                            ${!isSelected && isToday ? 'text-emerald-600 bg-emerald-50 border border-emerald-100' : ''}
                                        `}
                                    >
                                        {format(day, 'd')}
                                        {isSelected && (
                                            <motion.div
                                                layoutId="selectedDay"
                                                className="absolute inset-0 border-2 border-white/20 rounded-xl"
                                            />
                                        )}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="mt-4 pt-4 border-t border-slate-100 flex justify-center">
                            <button
                                onClick={() => {
                                    onChange(format(new Date(), 'yyyy-MM-dd'));
                                    setIsOpen(false);
                                }}
                                className="text-xs font-bold text-emerald-600 hover:text-emerald-700 py-1 px-3 rounded-lg hover:bg-emerald-50 transition-colors"
                            >
                                Hoy: {format(new Date(), "d 'de' MMMM", { locale: es })}
                            </button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
