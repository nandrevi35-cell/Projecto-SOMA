import React, { useState } from 'react';
import { Settings, Save, ChevronDown, ChevronUp, AlertCircle } from 'lucide-react';

interface ModuleConfigProps {
    moduleKey: string;
    title: string;
    description: string;
    icon: any;
    config: any;
    onUpdate: (key: string, newConfig: any) => void;
    schema: {
        fields: {
            key: string;
            label: string;
            type: 'text' | 'number' | 'select' | 'boolean';
            options?: { label: string; value: string }[];
            placeholder?: string;
        }[];
    };
}

export default function ModuleConfigCard({ moduleKey, title, description, icon: Icon, config, onUpdate, schema }: ModuleConfigProps) {
    console.log(`Rendering ModuleConfigCard for ${moduleKey}`, config);
    const [expanded, setExpanded] = useState(false);
    const [localConfig, setLocalConfig] = useState(config || { enabled: false });
    const isEnabled = localConfig.enabled;

    const handleToggle = () => {
        const newState = { ...localConfig, enabled: !isEnabled };
        setLocalConfig(newState);
        // If disabling, maybe collapse? If enabling, expand.
        if (!isEnabled) setExpanded(true);
        onUpdate(moduleKey, newState);
    };

    const handleChange = (fieldKey: string, value: any) => {
        const newState = { ...localConfig, [fieldKey]: value };
        setLocalConfig(newState);
        onUpdate(moduleKey, newState);
    };

    return (
        <div className={`bg-white rounded-xl border transition-all duration-300 ${isEnabled ? 'border-emerald-500 shadow-sm' : 'border-slate-200'}`}>
            <div className="p-6 flex items-start justify-between">
                <div className="flex items-start gap-4">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${isEnabled ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
                        <Icon className="w-6 h-6" />
                    </div>
                    <div>
                        <h3 className={`text-lg font-bold ${isEnabled ? 'text-slate-800' : 'text-slate-500'}`}>{title}</h3>
                        <p className="text-sm text-slate-500 max-w-md">{description}</p>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" className="sr-only peer" checked={isEnabled} onChange={handleToggle} />
                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-emerald-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                    </label>
                    <button
                        onClick={() => setExpanded(!expanded)}
                        className="p-2 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
                        disabled={!isEnabled}
                    >
                        {expanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                    </button>
                </div>
            </div>

            {/* Configuration Area */}
            {expanded && isEnabled && (
                <div className="px-6 pb-6 pt-0 border-t border-slate-100 mt-2 animate-in slide-in-from-top-2">
                    <div className="pt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                        {schema.fields.map((field) => (
                            <div key={field.key} className="space-y-2">
                                <label className="text-sm font-semibold text-slate-700">{field.label}</label>
                                {field.type === 'select' ? (
                                    <div className="relative">
                                        <select
                                            value={localConfig[field.key] || ''}
                                            onChange={(e) => handleChange(field.key, e.target.value)}
                                            className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 appearance-none"
                                        >
                                            <option value="" disabled>Seleccionar opción...</option>
                                            {field.options?.map((opt) => (
                                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                                            ))}
                                        </select>
                                        <ChevronDown className="absolute right-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />
                                    </div>
                                ) : (
                                    <input
                                        type={field.type}
                                        value={localConfig[field.key] || ''}
                                        onChange={(e) => handleChange(field.key, e.target.value)}
                                        placeholder={field.placeholder}
                                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                                    />
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
