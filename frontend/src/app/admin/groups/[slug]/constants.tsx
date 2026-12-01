import React from 'react';
import {
    PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark,
    Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award,
    ShieldCheck, Gift, PartyPopper
} from 'lucide-react';

export const ICON_MAP: any = {
    PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark,
    Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck
};

export const MODULES = {
    fees: {
        title: 'Cuotas y Aportes',
        description: 'Gestiona la periodicidad, montos y tipos de las cuotas de ahorro.',
        icon: Wallet,
        schema: {
            fields: [
                {
                    key: 'frequency',
                    label: 'Periodicidad del Ahorro',
                    type: 'select' as const,
                    options: [
                        { label: 'Mensual', value: 'monthly' }
                    ]
                },
                {
                    key: 'paymentDayOfMonth',
                    label: 'Día del Mes de Pago (1-31)',
                    type: 'select' as const,
                    showIfKey: 'frequency',
                    showIfValue: 'monthly',
                    options: Array.from({ length: 31 }, (_, i) => ({ label: `Día ${i + 1}`, value: `${i + 1}` }))
                },
                {
                    key: 'paymentDayOfWeek',
                    label: 'Día de la Semana de Pago',
                    type: 'select' as const,
                    showIfKey: 'frequency',
                    showIfValue: 'weekly',
                    options: [
                        { label: 'Lunes', value: 'mon' },
                        { label: 'Martes', value: 'tue' },
                        { label: 'Miércoles', value: 'wed' },
                        { label: 'Jueves', value: 'thu' },
                        { label: 'Viernes', value: 'fri' },
                        { label: 'Sábado', value: 'sat' },
                        { label: 'Domingo', value: 'sun' }
                    ]
                },
                {
                    key: 'amount',
                    label: 'Monto de Cuota de Ahorro ($)',
                    type: 'number' as const,
                    placeholder: '0.00'
                },
                {
                    key: 'skipDecember',
                    label: 'Sin cuota en diciembre',
                    type: 'switch' as const,
                    description: 'En diciembre se cierra el ciclo y el ahorro se devuelve: no se genera la cuota de ese mes, así que tampoco hay recordatorio ni multa. Gestión, agasajo y cuotas de préstamo siguen igual.'
                },
                // --- FINES CONFIGURATION ---
                {
                    key: 'fineType',
                    label: 'Tipo de Multa',
                    type: 'select' as const,
                    options: [
                        { label: 'Ninguna', value: 'none', icon: <div className="w-2 h-2 rounded-full bg-slate-300" /> },
                        { label: 'Monto Fijo Único', value: 'fixed', icon: <div className="w-2 h-2 rounded-full bg-emerald-500" /> },
                        { label: 'Porcentaje de Cuota', value: 'percentage_fixed', icon: <div className="w-2 h-2 rounded-full bg-blue-500" /> },
                        { label: 'Diaria Simple', value: 'daily_simple', icon: <div className="w-2 h-2 rounded-full bg-amber-500" /> },
                        { label: 'Escalonada (Inicial + Diario)', value: 'step_cumulative', icon: <div className="w-2 h-2 rounded-full bg-rose-500" /> },
                    ]
                },
                {
                    key: 'fineAmount',
                    label: 'Monto de Multa ($)',
                    type: 'number' as const,
                    placeholder: '5.00',
                    showIfKey: 'fineType',
                    showIfValue: 'fixed'
                },
                {
                    key: 'finePercentage',
                    label: 'Porcentaje de Multa (%)',
                    type: 'number' as const,
                    placeholder: '5',
                    showIfKey: 'fineType',
                    showIfValue: 'percentage_fixed'
                },
                {
                    key: 'fineDailyPercentage',
                    label: 'Porcentaje Diario (%)',
                    type: 'number' as const,
                    description: 'Ajuste diario tras la fecha límite.',
                    placeholder: '1',
                    showIfKey: 'fineType',
                    showIfValue: 'daily_simple'
                },
                {
                    key: 'fineInitialPercentage',
                    label: 'Porcentaje Inicial (%)',
                    type: 'number' as const,
                    description: 'Se aplica el primer día de retraso.',
                    placeholder: '10',
                    showIfKey: 'fineType',
                    showIfValue: 'step_cumulative'
                },
                {
                    key: 'fineDailyPercentageStep',
                    label: 'Porcentaje Diario (%)',
                    type: 'number' as const,
                    description: 'Se suma cada día subsiguiente.',
                    placeholder: '1',
                    showIfKey: 'fineType',
                    showIfValue: 'step_cumulative'
                },
            ]
        }
    },
    agasajo: {
        title: 'Agasajo Anual',
        description: 'Configura el aporte anual y su fecha límite de pago.',
        icon: Gift,
        schema: {
            fields: [
                { key: 'amount', label: 'Monto Total ($)', type: 'number' as const, placeholder: '100.00' },
                { key: 'months', label: 'Mes de vencimiento (1–12)', type: 'number' as const, placeholder: '3' },
                { key: 'paymentDayOfMonth', label: 'Día de vencimiento', type: 'number' as const, placeholder: '15' },
                {
                    key: 'fineType',
                    label: 'Tipo de Multa',
                    type: 'select' as const,
                    options: [
                        { label: 'Ninguna', value: 'none', icon: <div className="w-2 h-2 rounded-full bg-slate-300" /> },
                        { label: 'Monto Fijo Único', value: 'fixed', icon: <div className="w-2 h-2 rounded-full bg-emerald-500" /> },
                        { label: 'Porcentaje de Cuota', value: 'percentage_fixed', icon: <div className="w-2 h-2 rounded-full bg-blue-500" /> },
                        { label: 'Diaria Simple', value: 'daily_simple', icon: <div className="w-2 h-2 rounded-full bg-amber-500" /> },
                        { label: 'Escalonada (Inicial + Diario)', value: 'step_cumulative', icon: <div className="w-2 h-2 rounded-full bg-rose-500" /> },
                    ]
                },
                { key: 'fineAmount', label: 'Monto de Multa ($)', type: 'number' as const, placeholder: '5.00', showIfKey: 'fineType', showIfValue: 'fixed' },
                { key: 'finePercentage', label: 'Porcentaje de Multa (%)', type: 'number' as const, placeholder: '10', showIfKey: 'fineType', showIfValue: 'percentage_fixed' },
                { key: 'fineDailyPercentage', label: 'Porcentaje Diario (%)', type: 'number' as const, placeholder: '0.5', showIfKey: 'fineType', showIfValue: 'daily_simple' },
                { key: 'fineInitialPercentage', label: 'Porcentaje Inicial (%)', type: 'number' as const, placeholder: '10', showIfKey: 'fineType', showIfValue: 'step_cumulative' },
                { key: 'fineDailyPercentageStep', label: 'Porcentaje Diario (%)', type: 'number' as const, placeholder: '1', showIfKey: 'fineType', showIfValue: 'step_cumulative' },
            ]
        }
    },
    loans: {
        title: 'Préstamos',
        description: 'Habilita la solicitud y gestión de préstamos internos.',
        icon: Banknote,
        schema: {
            fields: [
                { key: 'interestRate', label: 'Tasa de Interés Mensual (%)', type: 'number' as const, placeholder: '5' },
                { key: 'maxAmount', label: 'Monto máximo ($; 0 = sin límite)', type: 'number' as const, placeholder: '500' },
                {
                    key: 'paymentDayOfMonth',
                    label: 'Día Límite de Pago de Interés (1-31)',
                    type: 'select' as const,
                    options: Array.from({ length: 31 }, (_, i) => ({ label: `Día ${i + 1}`, value: `${i + 1}` }))
                },
                // --- INTEREST FINES CONFIGURATION ---
                {
                    key: 'fineType',
                    label: 'Tipo de Multa (Sobre Interés)',
                    type: 'select' as const,
                    options: [
                        { label: 'Ninguna', value: 'none', icon: <div className="w-2 h-2 rounded-full bg-slate-300" /> },
                        { label: 'Monto Fijo Único', value: 'fixed', icon: <div className="w-2 h-2 rounded-full bg-emerald-500" /> },
                        { label: 'Porcentaje de Interés Mensual', value: 'percentage_fixed', icon: <div className="w-2 h-2 rounded-full bg-blue-500" /> },
                        { label: 'Diaria Simple (Sobre Interés)', value: 'daily_simple', icon: <div className="w-2 h-2 rounded-full bg-amber-500" /> },
                        { label: 'Escalonada (Sobre Interés)', value: 'step_cumulative', icon: <div className="w-2 h-2 rounded-full bg-rose-500" /> },
                    ]
                },
                {
                    key: 'fineAmount',
                    label: 'Monto de Multa ($)',
                    type: 'number' as const,
                    placeholder: '1.00',
                    showIfKey: 'fineType',
                    showIfValue: 'fixed'
                },
                {
                    key: 'finePercentage',
                    label: 'Porcentaje de Multa (%)',
                    type: 'number' as const,
                    description: 'Se aplica sobre el monto del interés mensual adeudado.',
                    placeholder: '5',
                    showIfKey: 'fineType',
                    showIfValue: 'percentage_fixed'
                },
                {
                    key: 'fineDailyPercentage',
                    label: 'Porcentaje Diario (%)',
                    type: 'number' as const,
                    description: 'Sobre el interés mensual, por cada día de retraso.',
                    placeholder: '0.5',
                    showIfKey: 'fineType',
                    showIfValue: 'daily_simple'
                },
                {
                    key: 'fineInitialPercentage',
                    label: 'Porcentaje Inicial (%)',
                    type: 'number' as const,
                    description: 'Sobre el interés mensual, se aplica el primer día.',
                    placeholder: '5',
                    showIfKey: 'fineType',
                    showIfValue: 'step_cumulative'
                },
                {
                    key: 'fineDailyPercentageStep',
                    label: 'Porcentaje Diario (%)',
                    type: 'number' as const,
                    description: 'Sobre el interés mensual, por cada día subsiguiente.',
                    placeholder: '0.5',
                    showIfKey: 'fineType',
                    showIfValue: 'step_cumulative'
                },
            ]
        }
    },
    adminFee: {
        title: 'Pago Administrativo',
        description: 'Configura un pago recurrente para gastos administrativos.',
        icon: Briefcase,
        schema: {
            fields: [
                {
                    key: 'frequency',
                    label: 'Regularidad del Pago',
                    type: 'select' as const,
                    options: [
                        { label: 'Mensual', value: 'monthly' }
                    ]
                },
                {
                    key: 'paymentDayOfMonth',
                    label: 'Día del Mes de Pago (1-31)',
                    type: 'select' as const,
                    showIfKey: 'frequency',
                    showIfValue: 'monthly',
                    options: Array.from({ length: 31 }, (_, i) => ({ label: `Día ${i + 1}`, value: `${i + 1}` }))
                },
                {
                    key: 'paymentDayOfWeek',
                    label: 'Día de la Semana de Pago',
                    type: 'select' as const,
                    showIfKey: 'frequency',
                    showIfValue: 'weekly',
                    options: [
                        { label: 'Lunes', value: 'mon' },
                        { label: 'Martes', value: 'tue' },
                        { label: 'Miércoles', value: 'wed' },
                        { label: 'Jueves', value: 'thu' },
                        { label: 'Viernes', value: 'fri' },
                        { label: 'Sábado', value: 'sat' },
                        { label: 'Domingo', value: 'sun' }
                    ]
                },
                { key: 'amount', label: 'Monto a Pagar ($)', type: 'number' as const, placeholder: '10.00' },
            ]
        }
    },
    extraActivity: {
        title: 'Actividad Extra',
        description: 'Gestiona actividades grupales como ventas, rifas y otros eventos.',
        icon: PartyPopper,
        schema: {
            fields: [
                {
                    key: 'fineType',
                    label: 'Tipo de Multa',
                    type: 'select' as const,
                    options: [
                        { label: 'Ninguna', value: 'none', icon: <div className="w-2 h-2 rounded-full bg-slate-300" /> },
                        { label: 'Monto Fijo Único', value: 'fixed', icon: <div className="w-2 h-2 rounded-full bg-emerald-500" /> },
                        { label: 'Porcentaje de Cuota', value: 'percentage_fixed', icon: <div className="w-2 h-2 rounded-full bg-blue-500" /> },
                        { label: 'Diaria Simple', value: 'daily_simple', icon: <div className="w-2 h-2 rounded-full bg-amber-500" /> },
                        { label: 'Escalonada (Inicial + Diario)', value: 'step_cumulative', icon: <div className="w-2 h-2 rounded-full bg-rose-500" /> },
                    ]
                },
                { key: 'fineAmount', label: 'Monto de Multa ($)', type: 'number' as const, placeholder: '5.00', showIfKey: 'fineType', showIfValue: 'fixed' },
                { key: 'finePercentage', label: 'Porcentaje de Multa (%)', type: 'number' as const, placeholder: '10', showIfKey: 'fineType', showIfValue: 'percentage_fixed' },
                { key: 'fineDailyPercentage', label: 'Porcentaje Diario (%)', type: 'number' as const, placeholder: '0.5', showIfKey: 'fineType', showIfValue: 'daily_simple' },
                { key: 'fineInitialPercentage', label: 'Porcentaje Inicial (%)', type: 'number' as const, placeholder: '10', showIfKey: 'fineType', showIfValue: 'step_cumulative' },
                { key: 'fineDailyPercentageStep', label: 'Porcentaje Diario (%)', type: 'number' as const, placeholder: '1', showIfKey: 'fineType', showIfValue: 'step_cumulative' },
            ]
        }
    }
};
