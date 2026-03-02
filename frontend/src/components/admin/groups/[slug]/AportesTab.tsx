import React from 'react';
import { PiggyBank, Search, UserPlus, Trash2, ArrowLeft, Calendar, History, TrendingUp, Wallet, Landmark, X, Check, Upload, CalendarClock, Trash, Settings } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import GenerateFeesModal from '@/components/admin/GenerateFeesModal';
import DeleteFeesModal from '@/components/admin/DeleteFeesModal';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import PremiumDatePicker from '@/components/ui/PremiumDatePicker'; // Added
import { Fee, Member, GroupGlobalSummary } from '@/app/admin/groups/[slug]/types';
import { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';

interface AportesTabProps {
    // State
    feeSearchQuery: string;
    setFeeSearchQuery: (query: string) => void;
    showGenerateFeesModal: boolean;
    setShowGenerateFeesModal: (show: boolean) => void;
    showDeleteFeesModal: boolean;
    setShowDeleteFeesModal: (show: boolean) => void;
    showEditDueDateModal: boolean;
    setShowEditDueDateModal: (show: boolean) => void;
    newDueDate: string;
    setNewDueDate: (date: string) => void;
    selectedDueDateTypes: string[];
    setSelectedDueDateTypes: (types: string[]) => void;
    updatingDueDate: boolean;

    // Data
    selectedMonthDate: Date;
    periodData: any;
    sortedMembers: any[];
    showAgasajoColumn: boolean;
    showAdminColumn: boolean;
    fees: Fee[];
    groupConfig: any;
    groupName: string;
    members: Member[];

    // Handlers
    navigateMonth: (direction: 'prev' | 'next') => void;
    fetchFees: () => void;
    handleUpdateDueDate: () => void;
    handleDeleteCharge: (id: string) => void;
    handleGenerateFees: (data: any) => void;
    handleDeleteMonthlyCharges: (months: string[]) => Promise<void>;
    currentTime: Date;

    // Extra Props (from logic hook)
    groupGlobalSummary: GroupGlobalSummary | null;
    setShowVoucherModal: (show: boolean) => void;
    handleViewVoucher: (url: string | undefined, date: string, amount: number, desc: string, ids?: string[], notes?: string, vouchers?: any[]) => void;
    monthlyCashFlow?: { fee: number; agasajo: number; adminFee: number; }; // Optional initially
    getAvatarColor: (first: string, last: string) => string;
    showChargeDeleteConfirm: boolean;
    setShowChargeDeleteConfirm: (show: boolean) => void;
    confirmDeleteCharge: () => void;
    fineExplanation: any;
    setFineExplanation: (exp: any) => void;
    setShowUnifiedConfig: (show: boolean) => void; // New prop
}

export default function AportesTab({
    feeSearchQuery,
    setFeeSearchQuery,
    showGenerateFeesModal,
    setShowGenerateFeesModal,
    showDeleteFeesModal,
    setShowDeleteFeesModal,
    showEditDueDateModal,
    setShowEditDueDateModal,
    newDueDate,
    setNewDueDate,
    selectedDueDateTypes,
    setSelectedDueDateTypes,
    updatingDueDate,
    selectedMonthDate,
    periodData,
    sortedMembers,
    showAgasajoColumn,
    showAdminColumn,
    fees,
    groupConfig,
    groupName,
    members,
    navigateMonth,
    fetchFees,
    handleUpdateDueDate,
    handleDeleteCharge,
    handleGenerateFees,
    handleDeleteMonthlyCharges,
    currentTime,
    groupGlobalSummary,
    setShowVoucherModal,
    handleViewVoucher,
    monthlyCashFlow,
    getAvatarColor,
    showChargeDeleteConfirm,
    setShowChargeDeleteConfirm,
    confirmDeleteCharge,
    fineExplanation,
    setFineExplanation,
    setShowUnifiedConfig
}: AportesTabProps) {

    return (
        <div className="space-y-6">
            {/* Header Actions - Expanded */}
            <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-6 mb-8 w-full">
                <div className="flex flex-col gap-4 w-full xl:w-auto">
                    <div>
                        <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                            <PiggyBank className="w-8 h-8 text-emerald-600" />
                            Administración de Aportes
                        </h2>
                        <p className="text-slate-500 font-medium mt-1">Monitorea y gestiona los ingresos mensuales del grupo de ahorro</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                        <div className="relative group w-full sm:w-80">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
                            <input
                                type="text"
                                placeholder="Buscar por nombre o teléfono..."
                                value={feeSearchQuery}
                                onChange={(e) => setFeeSearchQuery(e.target.value)}
                                className="w-full pl-12 pr-6 py-3 bg-white border border-slate-200 rounded-2xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all shadow-sm"
                            />
                        </div>
                        <div className="flex items-center gap-3">
                            <button
                                onClick={() => setShowUnifiedConfig(true)}
                                className="flex items-center gap-2 bg-white text-slate-700 hover:text-slate-900 border border-slate-200 px-6 py-3 rounded-2xl font-bold shadow-sm hover:shadow-md hover:border-slate-300 transition-all active:scale-95"
                            >
                                <Settings className="w-5 h-5 text-slate-400 group-hover:text-slate-600" />
                                Configurar
                            </button>
                            <button
                                onClick={() => setShowGenerateFeesModal(true)}
                                className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-6 py-3 rounded-2xl font-black shadow-xl shadow-slate-900/20 transition-all hover:scale-[1.02] active:scale-95"
                            >
                                <UserPlus className="w-5 h-5" />
                                Generar Cuotas
                            </button>
                            <button
                                onClick={() => setShowDeleteFeesModal(true)}
                                className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-6 py-3 rounded-2xl font-black shadow-xl shadow-slate-900/20 transition-all hover:scale-[1.02] active:scale-95"
                            >
                                <Trash2 className="w-5 h-5" />
                                Eliminar Cuotas
                            </button>
                            <button
                                onClick={() => {
                                    const firstCharge = Object.values(periodData.members || {})[0] as any;
                                    if (firstCharge && firstCharge.charges['fee']?.due_date) {
                                        setNewDueDate(firstCharge.charges['fee'].due_date.split('T')[0]);
                                    }
                                    setShowEditDueDateModal(true);
                                }}
                                className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-6 py-3 rounded-2xl font-black shadow-xl shadow-slate-900/20 transition-all hover:scale-[1.02] active:scale-95"
                            >
                                <CalendarClock className="w-5 h-5" />
                                Editar Vencimiento
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Month Navigation & Stats Detail */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                    <button
                        onClick={() => navigateMonth('prev')}
                        className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>

                    <div className="flex flex-col items-center">
                        <h3 className="text-lg font-bold text-slate-800 gap-2 flex items-center capitalize">
                            <Calendar className="w-5 h-5 text-emerald-600" />
                            {selectedMonthDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}
                        </h3>
                        {sortedMembers.length > 0 && sortedMembers[0]?.charges?.['fee']?.due_date && (
                            <span className="text-[11px] font-bold text-slate-400 mt-0.5">
                                Vencimiento: {new Date(sortedMembers[0].charges['fee'].due_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-4">
                        <button
                            onClick={() => fetchFees()}
                            className="p-2 hover:bg-white hover:shadow-sm rounded-lg transition-all text-slate-400 hover:text-emerald-600 group"
                            title="Refrescar datos"
                        >
                            <TrendingUp className="w-5 h-5 group-active:rotate-180 transition-transform" />
                        </button>

                        <button
                            onClick={() => navigateMonth('next')}
                            className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800"
                        >
                            <ArrowLeft className="w-5 h-5 rotate-180" />
                        </button>
                    </div>
                </div>

                {/* Fees Table - Expanded and Detailed */}
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-slate-50/50 border-y border-slate-100">
                                <th className="py-5 px-8 text-[11px] font-black text-slate-400 uppercase tracking-widest">Miembro</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Aporte Base</th>
                                {showAgasajoColumn && <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Agasajo</th>}
                                {showAdminColumn && <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Gestión</th>}
                                <th className="py-5 px-8 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Pendiente</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Estado de Pago</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {sortedMembers.length === 0 ? (
                                <tr>
                                    <td colSpan={10} className="py-24 text-center">
                                        <div className="flex flex-col items-center opacity-30">
                                            <Wallet className="w-16 h-16 mb-4" />
                                            <p className="text-xl font-bold">Sin registros</p>
                                            <p className="text-sm font-medium">No se han encontrado cuotas para este periodo.</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                sortedMembers.map((m: any) => (
                                    <tr key={m.user_id} className="hover:bg-slate-50/80 transition-all cursor-default group">
                                        <td className="py-6 px-8">
                                            <div className="flex items-center gap-4">
                                                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-sm shadow-sm border-2 border-white shrink-0 ${getAvatarColor(m.first_name, m.last_name)}`}>
                                                    {m.first_name[0]}{m.last_name[0]}
                                                </div>
                                                <div>
                                                    <div className="font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
                                                        {(`${m.last_name || ''} ${m.second_last_name || ''} ${m.first_name || ''} ${m.middle_name || ''}`).replace(/\s+/g, ' ').trim()}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="py-5 px-6 text-center relative group/fee">
                                            {(() => {
                                                const feeCharge = m.charges['fee'];
                                                if (!feeCharge) return <span className="text-slate-200">-</span>;
                                                const isPaid = feeCharge.status === 'paid';
                                                return (
                                                    <div className="flex flex-col items-center">
                                                        <div className={`flex flex-col items-center ${isPaid ? 'opacity-60' : ''}`}>
                                                            <span className={`text-sm font-black ${isPaid ? 'text-slate-400' : 'text-slate-700'}`}>
                                                                ${Number(feeCharge.amount).toFixed(2)}
                                                            </span>
                                                            {isPaid ? (
                                                                <div className="flex flex-col items-center gap-1 mt-1">
                                                                    <div className="bg-emerald-50 text-emerald-600 text-[9px] font-black px-1.5 py-0.5 rounded uppercase tracking-tighter border border-emerald-100">
                                                                        Pagado
                                                                    </div>
                                                                    {Number(feeCharge.fine) > 0 && (
                                                                        <div className="bg-amber-50 text-amber-600 text-[8px] font-black px-1 py-0.5 rounded-md border border-amber-100 whitespace-nowrap">
                                                                            Multa: +${Number(feeCharge.fine).toFixed(2)}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            ) : feeCharge.fine > 0 && (
                                                                <button
                                                                    onClick={() => setFineExplanation({
                                                                        show: true,
                                                                        chargeType: 'Cuota',
                                                                        amount: Number(feeCharge.amount),
                                                                        dueDate: feeCharge.due_date,
                                                                        daysOverdue: feeCharge.daysOverdue,
                                                                        fineType: groupConfig.fees?.fineType || 'none',
                                                                        fineAmount: feeCharge.fine,
                                                                        memberName: `${m.first_name} ${m.last_name}`
                                                                    })}
                                                                    className="text-[10px] font-bold text-rose-500 mt-0.5 whitespace-nowrap hover:underline cursor-pointer"
                                                                >
                                                                    +${Number(feeCharge.fine).toFixed(2)} multa
                                                                </button>
                                                            )}
                                                        </div>
                                                        <button
                                                            onClick={() => handleDeleteCharge(feeCharge.id)}
                                                            className="absolute -bottom-1 left-1/2 -translate-x-1/2 p-1 text-rose-400 hover:text-rose-600 transition-all opacity-0 group-hover/fee:opacity-100"
                                                            title="Eliminar aporte"
                                                        >
                                                            <Trash2 className="w-3 h-3" />
                                                        </button>
                                                    </div>
                                                );
                                            })()}
                                        </td>

                                        {showAgasajoColumn && (
                                            <td className="py-5 px-6 text-center relative group/agasajo">
                                                {(() => {
                                                    const agasajoCharges = Object.values(m.charges).filter((c: any) => c.type === 'agasajo' || c.type === 'Agasajo');
                                                    if (agasajoCharges.length === 0) return <span className="text-slate-200">-</span>;

                                                    return (
                                                        <div className="flex flex-col items-center gap-2">
                                                            {agasajoCharges.map((charge: any) => {
                                                                const isPaid = charge.status === 'paid';
                                                                const paidAmount = Number(charge.paid_amount || 0);
                                                                const totalAmount = Number(charge.amount);
                                                                const hasPartial = paidAmount > 0 && !isPaid;

                                                                return (
                                                                    <div key={charge.id} className="relative group/item">
                                                                        <div className={`flex flex-col items-center ${isPaid ? 'opacity-60' : ''}`}>
                                                                            <span className={`text-sm font-black ${isPaid ? 'text-slate-400' : 'text-slate-700'}`}>
                                                                                ${totalAmount.toFixed(2)}
                                                                            </span>

                                                                            {/* Show amount actually paid if partial */}
                                                                            {hasPartial && (
                                                                                <div className="mt-0.5 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 rounded border border-emerald-100 whitespace-nowrap">
                                                                                    Abonado: ${paidAmount.toFixed(2)}
                                                                                </div>
                                                                            )}

                                                                            {isPaid ? (
                                                                                <div className="flex flex-col items-center gap-1 mt-1">
                                                                                    <div className="bg-emerald-50 text-emerald-600 text-[9px] font-black px-1.5 py-0.5 rounded uppercase tracking-tighter border border-emerald-100">
                                                                                        Pagado
                                                                                    </div>
                                                                                    {Number(charge.fine) > 0 && (
                                                                                        <div className="bg-amber-50 text-amber-600 text-[8px] font-black px-1 py-0.5 rounded-md border border-amber-100 whitespace-nowrap">
                                                                                            Multa: +${Number(charge.fine).toFixed(2)}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            ) : charge.fine > 0 && (
                                                                                <button
                                                                                    onClick={() => setFineExplanation({
                                                                                        show: true,
                                                                                        chargeType: 'Agasajo',
                                                                                        amount: totalAmount,
                                                                                        dueDate: charge.due_date,
                                                                                        daysOverdue: charge.daysOverdue,
                                                                                        fineType: groupConfig.agasajo?.fineType || 'none',
                                                                                        fineAmount: charge.fine,
                                                                                        memberName: `${m.first_name} ${m.last_name}`
                                                                                    })}
                                                                                    className="text-[10px] font-bold text-rose-500 mt-0.5 whitespace-nowrap hover:underline cursor-pointer"
                                                                                >
                                                                                    +${Number(charge.fine).toFixed(2)} multa
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                        <button
                                                                            onClick={() => handleDeleteCharge(charge.id)}
                                                                            className="absolute -bottom-1 left-1/2 -translate-x-1/2 p-1 text-rose-400 hover:text-rose-600 transition-all opacity-0 group-hover/item:opacity-100 z-10"
                                                                            title="Eliminar agasajo"
                                                                        >
                                                                            <Trash2 className="w-3 h-3" />
                                                                        </button>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    );
                                                })()}
                                            </td>
                                        )}

                                        {showAdminColumn && (
                                            <td className="py-5 px-6 text-center relative group/admin">
                                                {(() => {
                                                    const adminCharge = m.charges['adminFee'] || m.charges['admin_fee'];
                                                    if (!adminCharge) return <span className="text-slate-200">-</span>;
                                                    const isPaid = adminCharge.status === 'paid';
                                                    return (
                                                        <div className="flex flex-col items-center">
                                                            <div className={`flex flex-col items-center ${isPaid ? 'opacity-60' : ''}`}>
                                                                <span className={`text-sm font-black ${isPaid ? 'text-slate-400' : 'text-slate-700'}`}>
                                                                    ${Number(adminCharge.amount).toFixed(2)}
                                                                </span>
                                                                {isPaid && (
                                                                    <div className="mt-1 bg-emerald-50 text-emerald-600 text-[9px] font-black px-1.5 py-0.5 rounded-md uppercase tracking-tighter border border-emerald-100">
                                                                        Pagado
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <button
                                                                onClick={() => handleDeleteCharge(adminCharge.id)}
                                                                className="absolute -bottom-1 left-1/2 -translate-x-1/2 p-1 text-rose-400 hover:text-rose-600 transition-all opacity-0 group-hover/admin:opacity-100"
                                                                title="Eliminar gestión"
                                                            >
                                                                <Trash2 className="w-3 h-3" />
                                                            </button>
                                                        </div>
                                                    );
                                                })()}
                                            </td>
                                        )}

                                        <td className="py-5 px-8 text-center bg-slate-50/30 align-middle">
                                            <div className={`text-xl font-black tracking-tighter ${m.totalPending <= 0 ? 'text-emerald-600' : 'text-slate-900'}`}>
                                                ${(m.totalPending ?? 0).toFixed(2)}
                                            </div>
                                        </td>

                                        <td className="py-5 px-6 text-center">
                                            <div className="flex items-center justify-center">
                                                {m.hasVoucher ? (
                                                    <button
                                                        onClick={() => handleViewVoucher(m.voucher_url, m.paid_at, m.totalAmount - m.monthlyPending, 'Aportes de ' + m.first_name, m.chargeIds, m.notes, m.vouchers)}
                                                        className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 text-emerald-700 rounded-xl text-[10px] font-black uppercase tracking-widest border border-emerald-100 hover:bg-emerald-100 transition-colors shadow-sm"
                                                    >
                                                        <Upload className="w-3 h-3" />
                                                        Comprobante
                                                    </button>
                                                ) : (
                                                    <div className={`mx-auto w-fit px-4 py-1.5 rounded-xl flex items-center gap-2 shadow-sm border ${m.allPaid
                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                                                        : 'bg-rose-50 text-rose-700 border-rose-100'
                                                        }`}>
                                                        <div className={`w-2 h-2 rounded-full ${m.allPaid ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'}`} />
                                                        <span className="text-xs font-black uppercase tracking-wider">
                                                            {m.allPaid ? 'Al Día' : 'Atrasado'}
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Modals Section */}
            <AnimatePresence>
                {showGenerateFeesModal && (
                    <GenerateFeesModal
                        key="generate-fees-modal"
                        isOpen={showGenerateFeesModal}
                        onClose={() => setShowGenerateFeesModal(false)}
                        onGenerate={(selectedMembers, selectedMonths) => handleGenerateFees({
                            memberIds: selectedMembers,
                            periods: selectedMonths
                        })}
                        members={members}
                        frequency="monthly"
                        existingCharges={fees}
                        currentDate={currentTime}
                    />
                )}
                {showDeleteFeesModal && (
                    <DeleteFeesModal
                        key="delete-fees-modal"
                        isOpen={showDeleteFeesModal}
                        onClose={() => setShowDeleteFeesModal(false)}
                        onDelete={handleDeleteMonthlyCharges}
                        groupName={groupName}
                        availableMonths={Array.from(new Set(fees.filter(f => ['fee', 'agasajo', 'adminFee', 'admin_fee'].includes(f.type)).map(f => f.period))).sort().reverse()}
                    />
                )}

                {showEditDueDateModal && (
                    <div key="edit-due-date-modal" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            className="bg-white rounded-3xl shadow-2xl w-full max-w-lg flex flex-col"
                        >
                            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50 rounded-t-3xl">
                                <h3 className="text-xl font-black text-slate-800">Ajustar Vencimiento</h3>
                                <button onClick={() => setShowEditDueDateModal(false)} className="text-slate-400 hover:text-slate-600 p-2 hover:bg-white rounded-full transition-all">
                                    <X className="w-6 h-6" />
                                </button>
                            </div>

                            <div className="p-6 space-y-6">
                                <div>
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Nueva Fecha de Pago</label>
                                    <PremiumDatePicker
                                        value={newDueDate}
                                        onChange={setNewDueDate}
                                    />
                                </div>

                                <div>
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4">¿Qué cargos actualizar?</label>
                                    <div className="grid grid-cols-1 gap-3">
                                        {[
                                            { id: 'fee', label: 'Aportes Mensuales' },
                                            { id: 'agasajo', label: 'Agasajo Navideño' },
                                            { id: 'admin_fee', label: 'Gastos de Gestión' }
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
                                                    : 'bg-white border-slate-100 text-slate-500 hover:border-slate-200'
                                                    }`}
                                            >
                                                <span className="font-bold text-sm">{type.label}</span>
                                                <div className={`w-6 h-6 rounded-full flex items-center justify-center border-2 transition-all ${selectedDueDateTypes.includes(type.id)
                                                    ? 'bg-emerald-500 border-emerald-500 text-white'
                                                    : 'bg-white border-slate-200'
                                                    }`}>
                                                    {selectedDueDateTypes.includes(type.id) && <Check className="w-4 h-4" />}
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-3 rounded-b-3xl">
                                <button
                                    onClick={() => setShowEditDueDateModal(false)}
                                    className="flex-1 py-3.5 rounded-2xl text-slate-500 font-bold hover:bg-white hover:text-slate-700 transition-all hover:shadow-sm"
                                >
                                    Cancelar
                                </button>
                                <button
                                    onClick={handleUpdateDueDate}
                                    disabled={updatingDueDate || selectedDueDateTypes.length === 0}
                                    className="flex-1 py-3.5 bg-slate-900 text-white rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl shadow-slate-900/20 hover:bg-black transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                                >
                                    {updatingDueDate ? 'Actualizando...' : 'Guardar'}
                                </button>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence >

            <ConfirmationModal
                isOpen={showChargeDeleteConfirm}
                onClose={() => setShowChargeDeleteConfirm(false)}
                onConfirm={confirmDeleteCharge}
                title="Eliminar Cargo"
                message="¿Estás seguro de que deseas eliminar este cargo? Esta acción no se puede deshacer."
                type="danger"
                confirmText="Sí, Eliminar"
            />
        </div >
    );
}
