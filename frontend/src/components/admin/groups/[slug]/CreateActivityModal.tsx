import React, { useState, useMemo } from 'react';
import FundingPreview from '@/components/capital/FundingPreview';
import { PartyPopper, Search, Wallet, Calendar, Package, DollarSign, CheckCircle2, Ticket, ShoppingBag, XCircle, AlertTriangle } from 'lucide-react';
import { ActivityAssignment, ExtraActivity } from './annual/activityTypes';
import { formatMemberName } from '@/lib/memberName';

// Extraído de ExtraActivityTab. Formulario de crear/editar una actividad extra:
// configuración (nombre, unidad, plazo, día límite, inversión) + asignación masiva de
// miembros con cantidad/precio. onCreate === handleCreateActivity/handleUpdateActivity.
export default function CreateActivityModal({
    members,
    currentTime,
    capitalDisponible,
    getAvatarColor,
    onClose,
    onCreate,
    saving,
    editingActivity,
    groupId,
}: {
    members: any[];
    currentTime: Date;
    capitalDisponible: number;
    getAvatarColor: (first: string, last: string) => string;
    onClose: () => void;
    onCreate: (data: { name: string; unitLabel: string; termMonths: number; paymentDeadlineDay: number; investmentCost: number; assignments: ActivityAssignment[] }) => void;
    saving: boolean;
    editingActivity?: ExtraActivity | null;
    /** Muestra de qué bolsas sale la inversión (FundingPreview; se oculta si el grupo no usa bolsas). */
    groupId?: string;
}) {
    const isEditing = !!editingActivity;
    const [name, setName] = useState(editingActivity?.name || '');
    const [unitLabel, setUnitLabel] = useState(editingActivity?.unitLabel || 'Unidades');
    const [termMonths, setTermMonths] = useState(String(editingActivity?.termMonths || '1'));
    const [paymentDeadlineDay, setPaymentDeadlineDay] = useState(String(editingActivity?.paymentDeadlineDay || '15'));
    const [investmentCost, setInvestmentCost] = useState(editingActivity ? String(editingActivity.investmentCost) : '');
    const [memberSearch, setMemberSearch] = useState('');
    const [assignments, setAssignments] = useState<ActivityAssignment[]>(editingActivity?.assignments || []);
    const [bulkQuantity, setBulkQuantity] = useState('');
    const [bulkPrice, setBulkPrice] = useState('');

    const getMemberInitials = (member: any) => {
        if (!member) return '??';
        return `${(member.last_name || '?')[0]}${(member.first_name || '?')[0]}`.toUpperCase();
    };

    const normalize = (str: string) => str.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

    const sortedMembers = useMemo(() =>
        [...members].sort((a, b) => `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`)),
        [members]
    );

    const filteredMembers = useMemo(() => {
        const s = normalize(memberSearch);
        if (!s) return sortedMembers;
        return sortedMembers.filter(m =>
            normalize(`${m.first_name || ''} ${m.last_name || ''} ${m.middle_name || ''} ${m.second_last_name || ''}`).includes(s)
        );
    }, [sortedMembers, memberSearch]);

    const selectedIds = new Set(assignments.map(a => a.memberId));
    const allSelected = selectedIds.size === sortedMembers.length && sortedMembers.length > 0;

    const toggleMember = (id: string) => {
        if (selectedIds.has(id)) {
            setAssignments(prev => prev.filter(a => a.memberId !== id));
        } else {
            setAssignments(prev => [...prev, { memberId: id, quantity: parseFloat(bulkQuantity) || 1, pricePerUnit: parseFloat(bulkPrice) || 0 }]);
        }
    };

    const toggleAll = () => {
        if (allSelected) {
            setAssignments([]);
        } else {
            setAssignments(sortedMembers.map(m => ({ memberId: m.id, quantity: parseFloat(bulkQuantity) || 1, pricePerUnit: parseFloat(bulkPrice) || 0 })));
        }
    };

    const updateAssignment = (id: string, field: 'quantity' | 'pricePerUnit', val: number) => {
        setAssignments(prev => prev.map(a => a.memberId === id ? { ...a, [field]: val } : a));
    };

    const applyBulkQuantity = () => {
        const q = parseFloat(bulkQuantity);
        if (q > 0) setAssignments(prev => prev.map(a => ({ ...a, quantity: q })));
    };

    const applyBulkPrice = () => {
        const p = parseFloat(bulkPrice);
        if (p > 0) setAssignments(prev => prev.map(a => ({ ...a, pricePerUnit: p })));
    };

    const totalRevenue = assignments.reduce((s, a) => s + a.quantity * a.pricePerUnit, 0);
    const investmentVal = parseFloat(investmentCost) || 0;
    const profit = totalRevenue - investmentVal;
    const maxCapital = isEditing ? capitalDisponible + (editingActivity?.investmentCost || 0) : capitalDisponible;
    const exceedsCapital = investmentVal > maxCapital && maxCapital > 0;
    const canProceed = !!name.trim() && parseInt(paymentDeadlineDay) > 0 && parseInt(paymentDeadlineDay) <= 31 && assignments.length > 0 && assignments.every(a => a.quantity > 0 && a.pricePerUnit > 0) && !exceedsCapital;

    const handleCreate = () => {
        onCreate({ name: name.trim(), unitLabel, termMonths: parseInt(termMonths) || 1, paymentDeadlineDay: parseInt(paymentDeadlineDay), investmentCost: parseFloat(investmentCost) || 0, assignments });
    };

    const unitPresets = [
        { label: 'Libras', icon: <Package className="w-3.5 h-3.5" /> },
        { label: 'Boletos', icon: <Ticket className="w-3.5 h-3.5" /> },
        { label: 'Unidades', icon: <ShoppingBag className="w-3.5 h-3.5" /> },
    ];

    const nextMonth = new Date(currentTime);
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    const nextMonthLabel = nextMonth.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-0 backdrop-blur-sm sm:p-4" onClick={onClose}>
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300 flex h-dvh w-full max-w-5xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-3xl" onClick={e => e.stopPropagation()}>
                {/* Header */}
                <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-white px-4 py-4 sm:px-8 sm:py-5">
                    <div className="flex items-center gap-4">
                        <div>
                            <h3 className="text-xl font-black text-slate-800 tracking-tight flex items-center gap-3">
                                <div className="p-2 bg-emerald-50 rounded-lg"><PartyPopper className="w-6 h-6 text-emerald-600" /></div>
                                {isEditing ? 'Editar Actividad' : 'Nueva Actividad'}
                            </h3>
                            <p className="text-sm text-slate-500 font-medium mt-1 ml-1">{isEditing ? 'Editar nombre y etiqueta' : 'Configura la actividad y asigna miembros'}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-3">
                        <button onClick={onClose} className="p-2 hover:bg-slate-50 rounded-full transition-all text-slate-400 hover:text-slate-600"><XCircle className="w-6 h-6" /></button>
                    </div>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto bg-slate-50/50">
                    <div className="p-6 space-y-4">
                        {/* Capital Card */}
                        <div className="bg-gradient-to-br from-emerald-50 to-teal-50 rounded-2xl p-4 border border-emerald-200/60 shadow-sm">
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="text-[10px] font-black text-emerald-600/70 uppercase tracking-widest mb-0.5">Capital Disponible</p>
                                    <p className="text-2xl font-black text-emerald-700 tracking-tighter">${capitalDisponible.toFixed(2)} <span className="text-xs font-bold text-emerald-500/60">USD</span></p>
                                </div>
                                <div className="p-2.5 bg-emerald-100/80 rounded-xl"><Wallet className="w-5 h-5 text-emerald-600" /></div>
                            </div>
                        </div>

                        {/* Config Fields */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Nombre de Actividad</label>
                                    <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Ej: Venta de Chancho..." autoFocus
                                        className="w-full px-4 py-3 bg-white border-2 border-slate-200 focus:border-emerald-500 rounded-xl text-base font-bold text-slate-800 focus:outline-none transition-all placeholder:text-slate-300 shadow-sm focus:ring-4 focus:ring-emerald-500/10" />
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Tipo de Unidad</label>
                                    <div className="flex gap-2 mt-1">
                                        {unitPresets.map(p => (
                                            <button key={p.label} onClick={() => setUnitLabel(p.label)}
                                                className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-3 rounded-xl font-bold text-xs transition-all border-2 ${unitLabel === p.label ? 'bg-emerald-50 text-emerald-700 border-emerald-400 shadow-sm' : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'}`}>
                                                {p.icon}{p.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Plazo de Pago</label>
                                    <div className="relative">
                                        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                        <input disabled={isEditing} type="number" value={termMonths} onChange={e => setTermMonths(e.target.value)} min="1" max="24"
                                            className="w-full pl-10 pr-16 py-3 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">meses</span>
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Día Límite</label>
                                    <div className="relative">
                                        <input disabled={isEditing} type="number" value={paymentDeadlineDay} onChange={e => setPaymentDeadlineDay(e.target.value)} min="1" max="31"
                                            className="w-full px-4 py-3 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">del mes</span>
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Inversión ($)</label>
                                    <div className="relative">
                                        <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                        <input disabled={isEditing} type="number" value={investmentCost} onChange={e => setInvestmentCost(e.target.value)} placeholder="0.00" step="0.01"
                                            className={`w-full pl-9 pr-4 py-3 bg-white border-2 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${exceedsCapital ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/10' : 'border-slate-200 focus:border-emerald-500 focus:ring-emerald-500/10'}`} />
                                    </div>
                                    {exceedsCapital && (
                                        <p className="text-xs font-bold text-rose-500 mt-1 flex items-center gap-1">
                                            <AlertTriangle className="w-3 h-3" /> Excede el capital disponible (${maxCapital.toFixed(2)})
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Bulk Controls + Stats */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
                            <div className="flex items-center justify-between mb-3">
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Asignar en masa a seleccionados</p>
                                <div className="flex items-center gap-4">
                                    <span className="text-[10px] font-black text-slate-400 uppercase">{assignments.length} miembros</span>
                                    <span className="text-sm font-black text-emerald-700">Total: ${totalRevenue.toFixed(2)}</span>
                                    <span className="text-[10px] font-bold text-slate-400 italic">Cobro en {nextMonthLabel}</span>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="flex gap-2 items-end">
                                    <div className="flex-1">
                                        <label className="text-[9px] font-bold text-slate-400 uppercase mb-1 block">Cantidad ({unitLabel})</label>
                                        <input disabled={isEditing} type="number" value={bulkQuantity} onChange={e => setBulkQuantity(e.target.value)} placeholder="Ej: 2" min="0" step="0.5"
                                            className="w-full px-3 py-2.5 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                    </div>
                                    <button onClick={applyBulkQuantity} disabled={isEditing || !bulkQuantity || assignments.length === 0}
                                        className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-black hover:bg-black transition-all disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap shadow-sm hover:shadow-md active:scale-95">Aplicar</button>
                                </div>
                                <div className="flex gap-2 items-end">
                                    <div className="flex-1">
                                        <label className="text-[9px] font-bold text-slate-400 uppercase mb-1 block">Precio por Unidad ($)</label>
                                        <input disabled={isEditing} type="number" value={bulkPrice} onChange={e => setBulkPrice(e.target.value)} placeholder="Ej: 2.50" min="0" step="0.01"
                                            className="w-full px-3 py-2.5 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                    </div>
                                    <button onClick={applyBulkPrice} disabled={isEditing || !bulkPrice || assignments.length === 0}
                                        className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-black hover:bg-black transition-all disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap shadow-sm hover:shadow-md active:scale-95">Aplicar</button>
                                </div>
                            </div>
                        </div>

                        {/* Member Table */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                            <div className="p-4 border-b border-slate-100 flex items-center gap-3">
                                <div className="relative flex-1">
                                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                                    <input type="text" placeholder="Buscar por nombre..." value={memberSearch} onChange={e => setMemberSearch(e.target.value)}
                                        className="w-full pl-12 pr-6 py-3 bg-white border border-slate-200 rounded-2xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all shadow-sm" />
                                </div>
                            </div>
                            <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                                <table className="w-full text-left">
                                    <thead className="sticky top-0 z-10">
                                        <tr className="bg-slate-50/50 border-y border-slate-100">
                                            <th className="py-4 px-6 w-14">
                                                <button disabled={isEditing} onClick={toggleAll} className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${allSelected ? 'bg-emerald-500 border-emerald-500' : 'border-slate-300 hover:border-emerald-400'}`}>
                                                    {allSelected && <CheckCircle2 className="w-4 h-4 text-white" />}
                                                </button>
                                            </th>
                                            <th className="py-4 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest">Miembro</th>
                                            <th className="py-4 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center w-28">{unitLabel}</th>
                                            <th className="py-4 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center w-32">Precio/Unid</th>
                                            <th className="py-4 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-right w-28">Total</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50">
                                        {filteredMembers.map(member => {
                                            const sel = selectedIds.has(member.id);
                                            const a = assignments.find(x => x.memberId === member.id);
                                            const tot = a ? a.quantity * a.pricePerUnit : 0;
                                            return (
                                                <tr key={member.id} className={`hover:bg-slate-50/80 transition-all cursor-default group ${sel ? 'bg-emerald-50/30' : ''}`}>
                                                    <td className="py-4 px-6">
                                                        <button disabled={isEditing} onClick={() => toggleMember(member.id)} className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${sel ? 'bg-emerald-500 border-emerald-500' : 'border-slate-300 hover:border-emerald-400'}`}>
                                                            {sel && <CheckCircle2 className="w-4 h-4 text-white" />}
                                                        </button>
                                                    </td>
                                                    <td className="py-4 px-6">
                                                        <div className="flex items-center gap-4">
                                                            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black text-sm shadow-sm border-2 border-white shrink-0 ${getAvatarColor(member.first_name || '', member.last_name || '')}`}>{getMemberInitials(member)}</div>
                                                            <div className="font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
                                                                {formatMemberName(member)}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        {sel ? (
                                                            <input disabled={isEditing} type="number" value={a?.quantity || ''} onChange={e => updateAssignment(member.id, 'quantity', parseFloat(e.target.value) || 0)} min="0" step="0.5"
                                                                className="w-20 mx-auto px-3 py-2 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 text-center focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                                        ) : <span className="text-slate-200">—</span>}
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        {sel ? (
                                                            <input disabled={isEditing} type="number" value={a?.pricePerUnit || ''} onChange={e => updateAssignment(member.id, 'pricePerUnit', parseFloat(e.target.value) || 0)} min="0" step="0.01" placeholder="0.00"
                                                                className="w-20 mx-auto px-3 py-2 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 text-center focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                                        ) : <span className="text-slate-200">—</span>}
                                                    </td>
                                                    <td className="py-4 px-6 text-right">
                                                        {sel ? <span className={`text-sm font-black ${tot > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>${tot.toFixed(2)}</span> : <span className="text-slate-200">—</span>}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Financial Summary */}
                        {assignments.length > 0 && (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 text-center">
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Inversión</p>
                                    <p className="text-xl font-black text-slate-800">${(parseFloat(investmentCost) || 0).toFixed(2)}</p>
                                </div>
                                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 text-center">
                                    <p className="text-[9px] font-black text-indigo-500 uppercase tracking-widest mb-1">Ingresos</p>
                                    <p className="text-xl font-black text-indigo-600">${totalRevenue.toFixed(2)}</p>
                                </div>
                                <div className={`rounded-2xl border shadow-sm p-4 text-center ${profit >= 0 ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}`}>
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Ganancia</p>
                                    <p className={`text-xl font-black ${profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>${profit.toFixed(2)}</p>
                                </div>
                            </div>
                        )}
                        {!isEditing && groupId && investmentVal > 0 && (
                            <FundingPreview groupId={groupId} amount={investmentVal} interestTotal={profit > 0 ? profit : undefined} label="costo de la actividad" />
                        )}
                    </div>
                </div>

                {/* Footer */}
                <div className="px-8 py-4 border-t border-slate-100 bg-white flex items-center justify-end shrink-0">
                    <div className="flex items-center gap-3">
                        <button onClick={onClose} className="px-5 py-2.5 text-slate-500 hover:text-slate-700 font-bold rounded-xl hover:bg-slate-100 transition-all">Cancelar</button>
                        <button onClick={handleCreate} disabled={saving || !canProceed}
                            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 rounded-2xl font-black shadow-lg transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100">
                            <CheckCircle2 className="w-5 h-5" />{saving ? 'Guardando...' : isEditing ? 'Guardar Cambios' : 'Crear Actividad'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
