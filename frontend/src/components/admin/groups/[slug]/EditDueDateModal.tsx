import React from 'react';
import { X, Check } from 'lucide-react';
import PremiumDatePicker from '@/components/ui/PremiumDatePicker';

interface EditDueDateModalProps {
    isOpen: boolean;
    onClose: () => void;
    newDueDate: string;
    setNewDueDate: (date: string) => void;
    selectedDueDateTypes: string[];
    setSelectedDueDateTypes: (types: string[]) => void;
    updatingDueDate: boolean;
    onSave: () => void;
}

// Extraído de AportesTab (modal "Ajustar Vencimiento"). Usa las mismas piezas de estado
// del hook (newDueDate / selectedDueDateTypes / handleUpdateDueDate).
export default function EditDueDateModal({
    isOpen, onClose, newDueDate, setNewDueDate,
    selectedDueDateTypes, setSelectedDueDateTypes, updatingDueDate, onSave,
}: EditDueDateModalProps) {
    if (!isOpen) return null;

    return (
        <div className="soma-sheet fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg flex flex-col animate-in fade-in zoom-in-95 duration-200">
                <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50 rounded-t-3xl">
                    <h3 className="text-xl font-black text-slate-800">Ajustar Vencimiento</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-2 hover:bg-white rounded-full transition-all">
                        <X className="w-6 h-6" />
                    </button>
                </div>

                <div className="p-6 space-y-6">
                    <div>
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Nueva Fecha de Pago</label>
                        <PremiumDatePicker value={newDueDate} onChange={setNewDueDate} />
                    </div>

                    <div>
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4">¿Qué cargos actualizar?</label>
                        <div className="grid grid-cols-1 gap-3">
                            {[
                                { id: 'fee', label: 'Aportes Mensuales' },
                                { id: 'agasajo', label: 'Agasajo Navideño' },
                                { id: 'admin_fee', label: 'Gastos de Gestión' },
                            ].map(type => (
                                <button
                                    key={type.id}
                                    onClick={() => {
                                        if (selectedDueDateTypes.includes(type.id)) {
                                            setSelectedDueDateTypes(selectedDueDateTypes.filter(t => t !== type.id));
                                        } else {
                                            setSelectedDueDateTypes([...selectedDueDateTypes, type.id]);
                                        }
                                    }}
                                    className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all ${selectedDueDateTypes.includes(type.id)
                                        ? 'bg-emerald-50 border-emerald-500 text-emerald-700 shadow-sm'
                                        : 'bg-white border-slate-100 text-slate-500 hover:border-slate-200'}`}
                                >
                                    <span className="font-bold text-sm">{type.label}</span>
                                    <div className={`w-6 h-6 rounded-full flex items-center justify-center border-2 transition-all ${selectedDueDateTypes.includes(type.id)
                                        ? 'bg-emerald-500 border-emerald-500 text-white'
                                        : 'bg-white border-slate-200'}`}>
                                        {selectedDueDateTypes.includes(type.id) && <Check className="w-4 h-4" />}
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-3 rounded-b-3xl">
                    <button
                        onClick={onClose}
                        className="flex-1 py-3.5 rounded-2xl text-slate-500 font-bold hover:bg-white hover:text-slate-700 transition-all hover:shadow-sm"
                    >
                        Cancelar
                    </button>
                    <button
                        onClick={onSave}
                        disabled={updatingDueDate || selectedDueDateTypes.length === 0}
                        className="flex-1 py-3.5 bg-slate-900 text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl shadow-slate-900/20 hover:bg-black transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        {updatingDueDate ? 'Actualizando...' : 'Guardar'}
                    </button>
                </div>
            </div>
        </div>
    );
}
