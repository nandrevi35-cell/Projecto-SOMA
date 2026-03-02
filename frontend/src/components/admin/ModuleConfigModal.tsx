import React, { useState, useEffect, useMemo } from 'react';
import { X, Save, AlertCircle, Calculator, TrendingUp, Calendar, DollarSign } from 'lucide-react';
import CustomSelect from '@/components/ui/CustomSelect';

interface FieldSchema {
    key: string;
    label: string;
    type: 'number' | 'text' | 'select' | 'date' | 'section' | 'switch';
    placeholder?: string;
    options?: { label: string; value: string | number; icon?: React.ReactNode }[];
    showIfKey?: string;
    showIfValue?: any;
    description?: string;
    header?: string; // For section headers
}

interface ConfigSchema {
    fields: FieldSchema[];
}

interface ModuleConfigModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    moduleKey: string;
    schema: ConfigSchema;
    currentConfig: any;
    onSave: (moduleKey: string, newConfig: any) => void;
    saving: boolean;
}

export default function ModuleConfigModal({ isOpen, onClose, title, moduleKey, schema, currentConfig, onSave, saving }: ModuleConfigModalProps) {
    const [config, setConfig] = useState(currentConfig || {});
    const enabled = config.enabled || false;

    // Simulation State
    const [simDays, setSimDays] = useState(5);

    useEffect(() => {
        setConfig(currentConfig || {});
    }, [currentConfig, isOpen]);

    const handleToggle = () => {
        setConfig({ ...config, enabled: !enabled });
    };

    const handleChange = (key: string, value: any) => {
        setConfig((prev: any) => ({ ...prev, [key]: value }));
    };

    const handleSave = () => {
        onSave(moduleKey, config);
    };

    // --- Simulation Logic ---
    const simulation = useMemo(() => {
        if (!config.enabled || (moduleKey !== 'fees' && moduleKey !== 'loans' && moduleKey !== 'extraActivity')) return null;

        // Base amount for simulation
        // For fees, it's the fixed amount. For loans, we simulate with a $100 interest base for visualization.
        const baseForFine = (moduleKey === 'loans' || moduleKey === 'extraActivity') ? 100 : (parseFloat(config.amount) || 0);
        const type = config.fineType || 'none';
        let fine = 0;
        let explanation = '';
        let details: { label: string; value: string }[] = [];

        if (type === 'fixed') {
            fine = parseFloat(config.fineAmount) || 0;
            explanation = `Multa fija de $${fine.toFixed(2)}`;
            details.push({ label: 'Costo Fijo', value: `$${fine.toFixed(2)}` });
        } else if (type === 'percentage_fixed') {
            const pct = parseFloat(config.finePercentage) || 0;
            fine = baseForFine * (pct / 100);
            explanation = `${pct}% del ${moduleKey === 'loans' ? 'interés' : 'monto'} ($${baseForFine})`;
            details.push({ label: `Porcentaje (${pct}%)`, value: `$${fine.toFixed(2)}` });
        } else if (type === 'daily_simple') {
            const dailyPct = parseFloat(config.fineDailyPercentage) || 0;
            const dailyAmount = baseForFine * (dailyPct / 100);
            fine = dailyAmount * simDays;
            explanation = `${dailyPct}% diario ($${dailyAmount.toFixed(2)}/día) por ${simDays} días`;
            details.push({ label: 'Costo Diario', value: `$${dailyAmount.toFixed(2)} / día` });
            details.push({ label: 'Días de Retraso', value: `${simDays} días` });
        } else if (type === 'step_cumulative') {
            const initPct = parseFloat(config.fineInitialPercentage) || 0;
            const dailyStep = parseFloat(config.fineDailyPercentageStep) || 0;

            const initialFine = baseForFine * (initPct / 100);
            const dailyStepAmount = baseForFine * (dailyStep / 100);

            // Days after the first one
            const extraDays = Math.max(0, simDays - 1);
            const dailyFine = dailyStepAmount * extraDays;

            fine = initialFine + dailyFine;
            explanation = `Inicial ${initPct}% + ${dailyStep}% por ${extraDays} días extra`;

            details.push({ label: `Multa Base (${initPct}%)`, value: `$${initialFine.toFixed(2)}` });
            if (extraDays > 0) {
                details.push({ label: `Tasa Diaria (${dailyStep}%)`, value: `$${dailyStepAmount.toFixed(2)} / día` });
                details.push({ label: `Acumulado Días Extra (${extraDays} días)`, value: `$${dailyFine.toFixed(2)}` });
            }
        }

        return {
            original: baseForFine,
            fine: fine,
            total: baseForFine + fine,
            explanation,
            details
        };

    }, [config, simDays, moduleKey]);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md font-sans antialiased">
            <div className={`bg-white rounded-[2rem] shadow-2xl w-full overflow-hidden animate-in fade-in zoom-in duration-300 flex flex-col md:flex-row
                ${simulation ? 'max-w-6xl' : 'max-w-lg'} transition-all ease-in-out border border-white/20`}>

                {/* Configuration Column */}
                <div className={`flex flex-col min-w-0 ${simulation ? 'md:w-1/2' : 'w-full'} bg-white`}>
                    {/* Header */}
                    <div className="px-8 py-6 border-b border-slate-100 flex items-center justify-between bg-white relative z-10">
                        <div>
                            <h3 className="text-2xl font-bold text-slate-800 tracking-tight">Configurar {title}</h3>
                            <p className="text-slate-500 text-sm mt-1 font-medium">Ajusta los parámetros del módulo.</p>
                        </div>
                        {!simulation && (
                            <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                                <X className="w-6 h-6" />
                            </button>
                        )}
                    </div>

                    <div className="p-6 space-y-5 overflow-y-auto max-h-[70vh] scrollbar-hide">
                        {/* Enable Toggle Card */}
                        <div className={`flex items-center justify-between p-5 rounded-2xl border transition-all duration-300 ${enabled ? 'bg-emerald-50/50 border-emerald-100/60' : 'bg-slate-50 border-slate-200'}`}>
                            <div>
                                <span className={`font-bold text-lg block tracking-tight ${enabled ? 'text-emerald-900' : 'text-slate-600'}`}>Estado del Módulo</span>
                                <span className="text-sm text-slate-500 font-medium">{enabled ? 'El módulo está activo y funcionando' : 'El módulo está deshabilitado'}</span>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input type="checkbox" className="sr-only peer" checked={enabled} onChange={handleToggle} />
                                <div className="w-14 h-8 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[4px] after:left-[4px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-emerald-500 shadow-sm"></div>
                            </label>
                        </div>

                        {enabled && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in slide-in-from-bottom-4 duration-500">
                                {schema.fields.map((field) => {
                                    if (field.showIfKey && config[field.showIfKey] !== field.showIfValue) return null;

                                    // Section Header Logic
                                    if (field.type === 'section') {
                                        return (
                                            <div key={field.key} className="md:col-span-2 pt-4 pb-2 mb-2 flex items-center justify-between">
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
                                        <div key={field.key} className={`group ${isFullWidth ? 'md:col-span-2' : 'col-span-1'}`}>
                                            {field.type === 'select' ? (
                                                <CustomSelect
                                                    label={field.label}
                                                    value={config[field.key] || ''}
                                                    onChange={(val) => handleChange(field.key, val)}
                                                    options={field.options || []}
                                                />
                                            ) : field.type === 'switch' ? (
                                                <div className="flex items-center justify-between w-full py-2 px-1">
                                                    <span className="text-sm font-bold text-slate-700">{field.label}</span>
                                                    <label className="relative inline-flex items-center cursor-pointer hover:scale-105 transition-transform duration-200">
                                                        <input
                                                            type="checkbox"
                                                            className="sr-only peer"
                                                            checked={config[field.key] === true || config[field.key] === 'true'}
                                                            onChange={(e) => handleChange(field.key, e.target.checked)}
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
                                                            value={config[field.key] || ''}
                                                            onChange={(e) => handleChange(field.key, e.target.value)}
                                                            placeholder={field.placeholder}
                                                            className="w-full px-4 py-3 bg-slate-50 border-transparent rounded-xl focus:bg-white focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none text-slate-800 font-medium transition-all duration-200 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none h-[50px] shadow-sm hover:bg-slate-100 focus:shadow-md"
                                                        />
                                                        {field.type === 'number' && (
                                                            <div className="absolute right-4 top-3.5 text-slate-400 pointer-events-none font-bold text-sm">
                                                                {field.key.toLowerCase().includes('percentage') ? '%' :
                                                                    field.key.toLowerCase().includes('amount') ? <DollarSign className="w-4 h-4" /> :
                                                                        field.key.toLowerCase().includes('months') ? <span className="text-xs uppercase font-bold tracking-wider">Meses</span> : null}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                            {field.description && <p className="text-xs text-slate-400 mt-1.5 ml-1 leading-snug font-medium">{field.description}</p>}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {enabled && <div className="h-4" />}
                    </div>

                    {/* Footer */}
                    <div className="px-8 py-5 bg-white border-t border-slate-100 flex justify-between items-center mt-auto">
                        <button onClick={onClose} className="text-slate-400 hover:text-slate-800 font-bold px-4 transition-colors text-sm">Cancelar</button>
                        <button
                            onClick={handleSave}
                            disabled={saving}
                            className="px-8 py-3 bg-slate-900 hover:bg-black text-white font-bold rounded-xl shadow-lg shadow-slate-900/20 transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                        >
                            {saving ? 'Guardando...' : <><Save className="w-4 h-4" /> Guardar Cambios</>}
                        </button>
                    </div>
                </div>

                {/* Simulation Panel (Dark Mode) */}
                {simulation && (config.fineType !== 'none') && (
                    <div className="md:w-1/2 bg-slate-900 text-white flex flex-col relative overflow-hidden bg-[url('/noise.png')]">

                        {/* Decorative Gradient Blob */}
                        <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/20 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 pointer-events-none"></div>
                        <div className="absolute bottom-0 left-0 w-64 h-64 bg-indigo-500/20 rounded-full blur-3xl translate-y-1/3 -translate-x-1/3 pointer-events-none"></div>

                        {/* Close Button for Desktop Layout */}
                        <div className="absolute top-6 right-6 z-20">
                            <button onClick={onClose} className="p-2 bg-slate-800 hover:bg-slate-700 rounded-full text-slate-400 hover:text-white transition-colors">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="p-8 flex-1 flex flex-col relative z-10">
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
                                            <span className="text-sm text-slate-300 font-medium group-hover:text-white transition-colors">{detail.label}</span>
                                            <span className="text-sm font-bold text-white bg-slate-700/50 px-3 py-1 rounded-lg border border-slate-600/30 font-mono">{detail.value}</span>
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
                                    <span className="text-slate-400 font-medium text-sm">{moduleKey === 'loans' ? 'Interés Base' : moduleKey === 'extraActivity' ? 'Cuota Base' : 'Cuota Original'}</span>
                                    <span className="font-bold text-emerald-400 text-lg">${simulation.original.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between items-center py-3 border-b border-slate-700 border-dashed">
                                    <div className="flex flex-col">
                                        <span className="text-rose-400 font-bold text-sm">Multa e Interés</span>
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
                                    <DivWrapper widthPct={(simulation.original / simulation.total) * 100} color="bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]" />
                                    <DivWrapper widthPct={(simulation.fine / simulation.total) * 100} color="bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.5)]" />
                                </div>
                            </div>

                            <div className="mt-6 pt-4 border-t border-slate-800">
                                <div className="flex gap-3 items-start opacity-60 hover:opacity-100 transition-opacity">
                                    <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                                    <p className="text-[11px] text-slate-300 leading-relaxed font-medium">
                                        Esta simulación muestra cómo crecería la deuda si el usuario no paga a tiempo. Los cargos reales se aplican automáticamente cada noche.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

// Helper for the bar chart
const DivWrapper = ({ widthPct, color }: { widthPct: number, color: string }) => (
    <div style={{ width: `${widthPct}%` }} className={`h-full ${color}`}></div>
);
