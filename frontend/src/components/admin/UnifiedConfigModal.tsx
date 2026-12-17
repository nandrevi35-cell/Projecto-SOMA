"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { X, Save, Settings2, BellRing, ShieldCheck, ChevronRight, Calculator } from 'lucide-react';
import { MODULES } from '@/app/admin/groups/[slug]/constants';
import SomaSelect from '@/components/ui/SomaSelect';
import { calculateFineFromDays } from '@/utils/financialUtils';
import { ReadOnlyNote, useConfigReadOnly } from '@/components/admin/ReadOnly';

interface UnifiedConfigModalProps {
    isOpen: boolean;
    initialModule?: string;
    onClose: () => void;
    groupConfig: any;
    onSave: (updatedConfig: any) => void;
    saving: boolean;
}

const TAB_ICONS: Record<string, any> = {
    fees: BellRing,
    agasajo: Settings2,
    adminFee: Settings2
};

export default function UnifiedConfigModal({ isOpen, onClose, groupConfig, onSave, saving, initialModule = 'fees' }: UnifiedConfigModalProps) {
    // El administrador de un grupo ve las reglas de cada módulo, sin cambiarlas.
    const readOnly = useConfigReadOnly();
    // Todos los módulos del grupo se configuran desde este único modal (antes
    // Préstamos y Actividad Extra usaban el ModuleConfigModal por separado).
    const FINANCIAL_MODULE_KEYS = ['fees', 'agasajo', 'loans', 'adminFee', 'extraActivity'];
    const financialModules = Object.entries(MODULES).filter(([key]) => FINANCIAL_MODULE_KEYS.includes(key));
    const [localConfig, setLocalConfig] = useState(groupConfig || {});
    const [showPreview, setShowPreview] = useState(false);
    const [activeTab, setActiveTab] = useState<string>(FINANCIAL_MODULE_KEYS[0]);

    // Simulation State
    const [simDays, setSimDays] = useState(5);

    // --- Simulation Logic ---
    const simulation = useMemo(() => {
        const activeModuleConfig = localConfig[activeTab] || {};
        const isEnabled = activeModuleConfig.enabled;
        // La proyección en vivo se basa en un monto fijo de cuota (`amount`). adminFee no
        // cobra multa; préstamos (multa sobre el interés de cada préstamo) y actividad
        // extra (monto por actividad) no tienen un `amount` fijo en su config, así que su
        // proyección sería sobre base $0 y engañosa -- se omite el panel para esos módulos.
        const MODULES_WITHOUT_FIXED_BASE = ['adminFee', 'loans', 'extraActivity'];
        if (!isEnabled || MODULES_WITHOUT_FIXED_BASE.includes(activeTab)) return null;

        // Base amount for simulation
        const baseForFine = parseFloat(activeModuleConfig.amount) || 0;
        const type = activeModuleConfig.fineType || 'none';
        const fine = calculateFineFromDays(baseForFine, simDays, activeModuleConfig);
        let explanation = '';
        let details: { label: string; value: string }[] = [];

        if (type === 'fixed') {
            explanation = `Multa fija de $${fine.toFixed(2)}`;
            details.push({ label: 'Costo Fijo', value: `$${fine.toFixed(2)}` });
        } else if (type === 'percentage_fixed') {
            const pct = parseFloat(activeModuleConfig.finePercentage) || 0;
            explanation = `${pct}% del monto ($${baseForFine})`;
            details.push({ label: `Porcentaje (${pct}%)`, value: `$${fine.toFixed(2)}` });
        } else if (type === 'daily_simple') {
            const dailyPct = parseFloat(activeModuleConfig.fineDailyPercentage) || 0;
            const dailyAmount = baseForFine * (dailyPct / 100);
            explanation = `${dailyPct}% diario ($${dailyAmount.toFixed(2)}/día) por ${simDays} días`;
            details.push({ label: 'Costo Diario', value: `$${dailyAmount.toFixed(2)} / día` });
            details.push({ label: 'Días de Retraso', value: `${simDays} días` });
        } else if (type === 'step_cumulative') {
            const initPct = parseFloat(activeModuleConfig.fineInitialPercentage) || 0;
            const dailyStep = parseFloat(activeModuleConfig.fineDailyPercentageStep) || 0;

            const initialFine = baseForFine * (initPct / 100);
            const dailyStepAmount = baseForFine * (dailyStep / 100);

            // Days after the first one
            const extraDays = Math.max(0, simDays - 1);
            const dailyFine = dailyStepAmount * extraDays;

            explanation = `Inicial ${initPct}% + ${dailyStep}% por ${extraDays} días extra`;

            details.push({ label: `Multa Base (${initPct}%)`, value: `$${initialFine.toFixed(2)}` });
            if (extraDays > 0) {
                details.push({ label: `Tasa Diaria (${dailyStep}%)`, value: `$${dailyStepAmount.toFixed(2)} / día` });
                details.push({ label: `Acumulado Días Extra (${extraDays} días)`, value: `$${dailyFine.toFixed(2)}` });
            }
        }

        return {
            original: baseForFine,
            fine,
            total: baseForFine + fine,
            explanation,
            details
        };

    }, [localConfig, simDays, activeTab]);

    useEffect(() => {
        if (isOpen) {
            setLocalConfig(groupConfig || {});
            setActiveTab(initialModule);
        }
    }, [groupConfig, isOpen, initialModule]);

    if (!isOpen) return null;

    const handleModuleToggle = (moduleKey: string, enabled: boolean) => {
        setLocalConfig((prev: any) => ({
            ...prev,
            [moduleKey]: {
                ...(['fees', 'adminFee'].includes(moduleKey) ? { frequency: 'monthly', paymentDayOfMonth: '15' } : {}),
                // Diciembre sin cuota es lo normal (el ahorro se devuelve en el cierre); lo
                // que ya esté guardado en el grupo manda sobre este valor inicial.
                ...(moduleKey === 'fees' ? { skipDecember: true } : {}),
                ...(prev[moduleKey] || {}),
                enabled
            }
        }));
    };

    const handleFieldChange = (moduleKey: string, fieldKey: string, value: any) => {
        setLocalConfig((prev: any) => ({
            ...prev,
            [moduleKey]: {
                ...(prev[moduleKey] || {}),
                [fieldKey]: value
            }
        }));
    };

    const handleSave = () => {
        onSave(localConfig);
    };

    const activeModule = MODULES[activeTab as keyof typeof MODULES];
    const activeModuleConfig = localConfig[activeTab] || {};
    const isEnabled = activeModuleConfig.enabled;

    return (
        <div className="soma-config-dialog fixed inset-0 z-[100] flex items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-md font-sans antialiased">
            <div role="dialog" aria-modal="true" aria-label="Configuración del grupo" className={`bg-white rounded-none sm:rounded-[2rem] shadow-2xl w-full overflow-hidden animate-in fade-in zoom-in duration-300 flex flex-col md:flex-row
                ${simulation && (activeModuleConfig.fineType !== 'none') ? 'max-w-[84rem]' : 'max-w-4xl'} transition-all ease-in-out border border-white/20`}
                style={{ maxHeight: '85vh' }}>

                {/* Left Side: Sidebar + Config Content */}
                <div className="flex flex-1 min-h-0 min-w-0 bg-white">
                    {/* Sidebar Tabs */}
                    <div className="w-56 bg-slate-50 border-r border-slate-100 overflow-y-auto p-4 space-y-2 z-10 shrink-0 hidden md:block">
                        <div className="mb-6 mt-2 ml-2">
                            <span className="text-[10px] uppercase font-black text-slate-400 tracking-widest">Módulos del Grupo</span>
                        </div>
                        {financialModules.map(([key, module]) => {
                            const Icon = module.icon;
                            const isActive = activeTab === key;
                            const isModuleEnabled = localConfig[key]?.enabled;

                            return (
                                <button
                                    key={key}
                                    onClick={() => setActiveTab(key)}
                                    className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all duration-200 group relative
                                        ${isActive
                                            ? 'bg-white shadow-sm shadow-slate-200/50 text-emerald-600 border border-slate-100'
                                            : 'text-slate-500 hover:bg-white/50 hover:text-slate-800 border border-transparent'}`}
                                >
                                    <div className={`p-2 rounded-lg transition-colors ${isActive ? 'bg-emerald-50' : 'bg-slate-100 group-hover:bg-white'}`}>
                                        <Icon className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 text-left">
                                        <div className="font-bold text-sm tracking-tight leading-none mb-1">{module.title}</div>
                                        <div className="text-[10px] uppercase font-bold tracking-widest opacity-50">
                                            {isModuleEnabled ? 'Activado' : 'Desactivado'}
                                        </div>
                                    </div>
                                    {isActive && (
                                        <div className="absolute right-2 w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {/* Middle Column: Header + Config Content */}
                    <div className="flex-1 flex flex-col min-h-0 min-w-0 border-r border-slate-100 bg-white">
                        {/* Header */}
                        <div className="px-4 py-4 sm:px-8 sm:py-6 border-b border-slate-100 flex items-center justify-between bg-white relative z-10 shrink-0">
                            <div>
                                <h3 className="text-2xl font-bold text-slate-800 tracking-tight">Configuración del Grupo</h3>
                                <p className="text-slate-500 text-sm mt-1 font-medium">Gestiona todos los parámetros de tu grupo.</p>
                            </div>
                            <button aria-label="Cerrar configuración" onClick={onClose} className="min-h-11 min-w-11 flex items-center justify-center p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                                    <X className="w-6 h-6" />
                                </button>
                        </div>

                        {/* Content Area */}
                        <div className="min-h-0 p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 scrollbar-hide">
                            <div className="md:hidden"><SomaSelect label="Módulo" value={activeTab} onChange={setActiveTab} options={financialModules.map(([key, module]) => ({ value: key, label: module.title }))} /></div>
                            {readOnly && <ReadOnlyNote />}
                            <fieldset disabled={readOnly} className="contents">
                            {/* Enable Toggle Card */}
                            <div className={`flex items-center justify-between p-5 rounded-2xl border transition-all duration-300 ${isEnabled ? 'bg-emerald-50/50 border-emerald-100/60' : 'bg-slate-50 border-slate-200'}`}>
                                <div>
                                    <span className={`font-bold text-lg block tracking-tight ${isEnabled ? 'text-emerald-900' : 'text-slate-600'}`}>Estado del Módulo</span>
                                    <span className="text-sm text-slate-500 font-medium">{isEnabled ? 'El módulo está activo y funcionando' : 'El módulo está deshabilitado'}</span>
                                </div>
                                <label className="relative inline-flex items-center cursor-pointer">
                                    <input type="checkbox" className="sr-only peer" checked={isEnabled} onChange={(e) => handleModuleToggle(activeTab, e.target.checked)} />
                                    <div className="w-14 h-8 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[4px] after:left-[4px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-emerald-500 shadow-sm"></div>
                                </label>
                            </div>

                            {/* Dynamic Fields */}
                            {isEnabled ? (
                                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 animate-in slide-in-from-bottom-4 duration-500">
                                    {activeModule.schema.fields.map((field: any) => {
                                        if (field.showIfKey && activeModuleConfig[field.showIfKey] !== field.showIfValue) return null;

                                        // Section Header Logic
                                        if (field.type === 'section') {
                                            return (
                                                <div key={field.key} className="xl:col-span-2 pt-4 pb-2 mb-2 flex items-center justify-between">
                                                    <div>
                                                        <h4 className="text-sm uppercase tracking-wider font-bold text-slate-400">{field.label}</h4>
                                                        {field.description && <p className="text-sm text-slate-500 mt-1">{field.description}</p>}
                                                    </div>
                                                    <div className="h-px bg-slate-100 flex-1 ml-4 self-center"></div>
                                                </div>
                                            );
                                        }

                                        // Spanning Logic
                                        const isFullWidth = field.type === 'text' || field.key === 'amount' || field.type === 'switch';

                                        return (
                                            <div key={field.key} className={`group ${isFullWidth ? 'xl:col-span-2' : 'col-span-1'}`}>
                                                {field.type === 'select' ? (
                                                    <SomaSelect
                                                        label={field.label}
                                                        value={String(activeModuleConfig[field.key] ?? '')}
                                                        onChange={(val) => handleFieldChange(activeTab, field.key, val)}
                                                        options={field.options || []}
                                                    />
                                                ) : field.type === 'switch' ? (
                                                    <div className="flex items-center justify-between gap-4 w-full py-2 px-1">
                                                        <span className="min-w-0">
                                                            <span className="block text-sm font-bold text-slate-700">{field.label}</span>
                                                            {field.description && <span className="block text-xs text-slate-400 mt-1 leading-snug font-medium">{field.description}</span>}
                                                        </span>
                                                        <label className="relative inline-flex shrink-0 items-center cursor-pointer hover:scale-105 transition-transform duration-200">
                                                            <input
                                                                type="checkbox"
                                                                aria-label={field.label}
                                                                className="sr-only peer"
                                                                checked={activeModuleConfig[field.key] === true || activeModuleConfig[field.key] === 'true'}
                                                                onChange={(e) => handleFieldChange(activeTab, field.key, e.target.checked)}
                                                            />
                                                            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500 shadow-sm"></div>
                                                        </label>
                                                    </div>
                                                ) : (
                                                    <div className="w-full">
                                                        <div className="min-h-[1.75rem] flex items-end mb-1">
                                                            <label className="block text-sm font-bold text-slate-700 leading-tight w-full" title={field.label}>{field.label}</label>
                                                        </div>
                                                        <div className="relative">
                                                            <input
                                                                type={field.type}
                                                                value={activeModuleConfig[field.key] ?? ''}
                                                                onChange={(e) => handleFieldChange(activeTab, field.key, e.target.value)}
                                                                placeholder={field.placeholder}
                                                                className="w-full px-4 py-3 bg-slate-50 border-transparent rounded-xl focus:bg-white focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none text-slate-800 font-medium transition-all duration-200 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none h-[50px] shadow-sm hover:bg-slate-100 focus:shadow-md"
                                                            />
                                                            {field.type === 'number' && (
                                                                <div className="absolute right-4 top-3.5 text-slate-400 pointer-events-none font-bold text-sm">
                                                                    {(field.key.toLowerCase().includes('percentage') || field.key === 'interestRate') ? '%' :
                                                                        field.key.toLowerCase().includes('amount') ? <span className="font-bold">$</span> :
                                                                            field.key.toLowerCase().includes('months') ? <span className="text-xs uppercase font-bold tracking-wider">Mes</span> : null}
                                                                </div>
                                                            )}
                                                        </div>
                                                        {field.description && <p className="text-xs text-slate-400 mt-1.5 ml-1 leading-snug font-medium">{field.description}</p>}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="flex-1 flex flex-col items-center justify-center py-20 bg-slate-50/50 rounded-2xl border-2 border-dashed border-slate-200 animate-in fade-in duration-700 h-full mt-4">
                                    <div className="w-20 h-20 bg-white rounded-2xl flex items-center justify-center shadow-xl shadow-slate-200/50 mb-4">
                                        <activeModule.icon className="w-10 h-10 text-slate-300" />
                                    </div>
                                    <h5 className="text-lg font-bold text-slate-400 tracking-tight">Módulo Desactivado</h5>
                                    <p className="text-slate-400 font-medium mt-1 max-w-xs text-center text-sm px-4">
                                        Activa este módulo usando el interruptor superior para configurar sus parámetros.
                                    </p>
                                </div>
                            )}
                            {isEnabled && <div className="h-4" />}
                            </fieldset>
                        </div>

                        {/* Footer */}
                        <div className="px-8 py-5 bg-white border-t border-slate-100 flex justify-between items-center mt-auto shrink-0 z-10">
                            <span className="hidden sm:block text-xs font-bold tracking-tight text-slate-500">Editando: <span className="text-slate-700">{activeModule.title}</span></span>
                            <div className="flex w-full sm:w-auto justify-end gap-2 sm:gap-4">
                                <button onClick={onClose} className="min-h-11 text-slate-400 hover:text-slate-800 font-bold px-4 transition-colors text-sm">
                                    {readOnly ? 'Cerrar' : 'Cancelar'}
                                </button>
                                {!readOnly && <button
                                    onClick={handleSave}
                                    disabled={saving}
                                    className="px-4 sm:px-8 py-3 bg-slate-900 hover:bg-black text-white font-bold rounded-xl shadow-lg shadow-slate-900/20 transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 whitespace-nowrap text-sm"
                                >
                                    {saving ? 'Guardando...' : <><Save className="w-4 h-4" /> Guardar Cambios</>}
                                </button>}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Simulation Panel (Dark Mode) */}
                {simulation && (activeModuleConfig.fineType !== 'none') && (
                    <div className="md:contents">
                    <button type="button" aria-expanded={showPreview} aria-controls="soma-config-preview" onClick={() => setShowPreview(value => !value)} className="flex min-h-12 w-full items-center justify-between border-t border-slate-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900 md:hidden"><span>{showPreview ? 'Ocultar cálculo de multa' : 'Ver cálculo de multa'}</span><span>${simulation.fine.toFixed(2)}</span></button>
                    <div id="soma-config-preview" className={`${showPreview ? 'flex' : 'hidden'} md:flex max-h-[35dvh] md:max-h-none md:w-[400px] bg-slate-900 text-white flex-col relative overflow-hidden bg-[url('/noise.png')] shrink-0`}>
                        {/* Decorative Gradient Blob */}
                        <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/20 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 pointer-events-none"></div>
                        <div className="absolute bottom-0 left-0 w-64 h-64 bg-indigo-500/20 rounded-full blur-3xl translate-y-1/3 -translate-x-1/3 pointer-events-none"></div>

                        {/* Close Button for Desktop Layout */}
                        <div className="hidden md:block absolute top-6 right-6 z-20">
                            <button onClick={onClose} className="p-2 bg-slate-800 hover:bg-slate-700 rounded-full text-slate-400 hover:text-white transition-colors">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="p-4 md:p-8 min-h-0 flex-1 flex flex-col relative z-10 overflow-y-auto scrollbar-hide">
                            <div className="flex items-center gap-4 mb-8">
                                <div className="p-3 bg-slate-800 rounded-xl shadow-lg shadow-black/20 border border-slate-700">
                                    <Calculator className="w-6 h-6 text-emerald-400" />
                                </div>
                                <div>
                                    <h4 className="text-xl font-bold text-white tracking-tight">Proyección en Vivo</h4>
                                    <p className="text-xs text-slate-400 font-medium mt-0.5">Basado en tu configuración actual</p>
                                </div>
                            </div>

                            {/* Detailed Breakdown Card */}
                            <div className="bg-slate-800/50 backdrop-blur-md rounded-2xl p-6 border border-slate-700/50 mb-6 relative overflow-hidden">
                                <div className="absolute top-0 left-0 w-1 h-full bg-rose-500"></div>
                                <h5 className="text-[10px] uppercase tracking-widest font-bold text-slate-400 mb-4">Desglose de Costos</h5>
                                <div className="space-y-4">
                                    {simulation.details.map((detail, idx) => (
                                        <div key={idx} className="flex justify-between items-center group">
                                            <span className="text-sm text-slate-300 font-medium group-hover:text-white transition-colors truncate pr-4">{detail.label}</span>
                                            <span className="text-sm font-bold text-white bg-slate-700/50 px-3 py-1 rounded-lg border border-slate-600/30 font-mono shrink-0">{detail.value}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Slider Section */}
                            <div className="bg-slate-800/80 rounded-2xl p-6 shadow-lg shadow-black/20 border border-slate-700 mb-8">
                                <label className="block text-sm font-bold text-slate-200 mb-5 flex justify-between items-end">
                                    <span>Tiempo Transcurrido</span>
                                    <span className="text-rose-400 font-black text-lg bg-rose-500/10 px-3 py-0.5 rounded-lg border border-rose-500/20">{simDays} días</span>
                                </label>
                                <input
                                    type="range"
                                    min="1"
                                    max="60"
                                    value={simDays}
                                    onChange={(e) => setSimDays(parseInt(e.target.value))}
                                    className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-rose-500 hover:accent-rose-400 transition-all focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                                />
                                <div className="flex justify-between text-[10px] uppercase tracking-wider text-slate-500 mt-3 font-bold">
                                    <span>1 día</span>
                                    <span>60 días</span>
                                </div>
                            </div>

                            {/* Results */}
                            <div className="space-y-4 mt-auto">
                                <div className="flex justify-between items-center py-3 border-b border-slate-700 border-dashed">
                                    <span className="text-slate-400 font-medium text-sm">Cuota Original</span>
                                    <span className="font-bold text-emerald-400 text-lg">${simulation.original.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between items-center py-3 border-b border-slate-700 border-dashed">
                                    <div className="flex flex-col">
                                        <span className="text-rose-400 font-bold text-sm">Multa por Retraso</span>
                                        <span className="text-[10px] text-slate-500 leading-tight mt-0.5">Penalización acumulada</span>
                                    </div>
                                    <span className="font-black text-xl text-rose-500">+${simulation.fine.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between items-center pt-5 pb-2">
                                    <span className="font-bold text-slate-300 text-lg">Total a Pagar</span>
                                    <div className="text-right">
                                        <span className="text-4xl font-black block tracking-tighter text-white drop-shadow-lg">${simulation.total.toFixed(2)}</span>
                                    </div>
                                </div>
                            </div>

                            {/* Visual Graph Bar (Dark Mode) */}
                            <div className="mt-6 mb-2">
                                <div className="h-2 w-full bg-slate-700 rounded-full overflow-hidden flex">
                                    <DivWrapper widthPct={simulation.total === 0 ? 0 : (simulation.original / simulation.total) * 100} color="bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]" />
                                    <DivWrapper widthPct={simulation.total === 0 ? 0 : (simulation.fine / simulation.total) * 100} color="bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.5)]" />
                                </div>
                            </div>

                            <p className="mt-5 border-t border-slate-800 pt-3 text-xs font-semibold text-slate-300">Proyección · No registra cargos</p>
                        </div>
                    </div></div>
                )}
            </div>
        </div>
    );

}

// Helper for the bar chart
const DivWrapper = ({ widthPct, color }: { widthPct: number, color: string }) => (
    <div style={{ width: `${widthPct}%` }} className={`h-full ${color}`}></div>
);
