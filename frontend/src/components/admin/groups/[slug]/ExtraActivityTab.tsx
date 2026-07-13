'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
    PartyPopper,
    Plus,
    Search,
    ArrowLeft,
    XCircle,
    ChevronRight,
    Wallet,
    Users,
    Calendar,
    Package,
    DollarSign,
    CheckCircle2,
    Trash2,
    History as HistoryIcon,
    Tag,
    ShoppingBag,
    Ticket,
    Info,
    Pencil,
    AlertTriangle
} from 'lucide-react';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { useTime } from '@/context/TimeContext';
import { calculateDaysOverdue, calculateFineFromDays, getFineConfig } from '@/utils/financialUtils';
import FineExplanationModal from '@/components/admin/groups/[slug]/FineExplanationModal';

// ─── TYPES ──────────────────────────────────────────────────────────

interface ActivityAssignment {
    memberId: string;
    quantity: number;
    pricePerUnit: number;
}

interface ExtraActivity {
    id: string;
    name: string;
    unitLabel: string;
    termMonths: number;
    paymentDeadlineDay: number;
    investmentCost: number;
    assignments: ActivityAssignment[];
    createdAt: Date;
    status: 'active' | 'completed';
}

interface ExtraActivityTabProps {
    groupId: string;
    slug: string;
    members: any[];
    groupConfig: any;
    currentTime: Date;
    getAvatarColor: (first: string, last: string) => string;
    selectedActivityMonthDate: Date;
    navigateActivityMonth: (direction: 'prev' | 'next') => void;
}

// ─── MAIN COMPONENT ─────────────────────────────────────────────

export default function ExtraActivityTab({
    groupId,
    slug,
    members,
    groupConfig,
    currentTime,
    getAvatarColor,
    selectedActivityMonthDate,
    navigateActivityMonth,
}: ExtraActivityTabProps) {
    const [activities, setActivities] = useState<ExtraActivity[]>([]);
    const [activityCharges, setActivityCharges] = useState<any[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [editingActivity, setEditingActivity] = useState<ExtraActivity | null>(null);
    const [activityToDelete, setActivityToDelete] = useState<{ id: string; name: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const [capitalDisponible, setCapitalDisponible] = useState(0);
    const [fineExplanation, setFineExplanation] = useState<any>(null);

    // Optimized fetchCapital: only triggered when month/year changes
    const currentMonthKey = useMemo(() => {
        const now = currentTime || new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }, [currentTime?.getFullYear(), currentTime?.getMonth()]);

    const fetchCapital = useCallback(async () => {
        if (!groupId) return;
        try {
            const res = await fetch(`/api/admin/charges/group/${groupId}/metrics/${currentMonthKey}`);
            if (res.ok) {
                const data = await res.json();
                // Efectivo real en caja (no patrimonio): no se puede invertir dinero que
                // está prestado y aún no vuelve. physicalCash = recaudado − prestado −
                // invertido + movimientos. Ver unificación de liquidez.
                setCapitalDisponible(data?.global?.physicalCash ?? data?.global?.availableLiquidity ?? 0);
            }
        } catch (e) { console.error('Error fetching capital:', e); }
    }, [groupId, currentMonthKey]);

    useEffect(() => { fetchCapital(); }, [fetchCapital]);

    // Fetch activities from DB
    const fetchActivities = useCallback(async () => {
        try {
            const res = await fetch(`/api/admin/extra-activities/group/${groupId}`);
            if (res.ok) {
                const data = await res.json();
                setActivities(data.map((a: any) => ({
                    id: a.id,
                    name: a.name,
                    unitLabel: a.unit_label,
                    termMonths: a.term_months || 1,
                    paymentDeadlineDay: a.payment_deadline_day,
                    investmentCost: parseFloat(a.investment_cost) || 0,
                    assignments: (a.assignments || []).filter((x: any) => x.memberId).map((x: any) => ({
                        memberId: x.memberId,
                        quantity: parseFloat(x.quantity) || 0,
                        pricePerUnit: parseFloat(x.pricePerUnit) || 0,
                    })),
                    createdAt: new Date(a.created_at),
                    status: a.status || 'active',
                })));
            }
        } catch (e) { console.error('Error fetching activities:', e); }
    }, [groupId]);

    useEffect(() => { fetchActivities(); }, [fetchActivities]);

    // Fetch extra_activity charges from DB
    const fetchActivityCharges = useCallback(async () => {
        try {
            const res = await fetch(`/api/admin/groups/${slug}/fees`);
            if (res.ok) {
                const data = await res.json();
                const charges = (data.fees || []).filter((c: any) => c.type === 'extra_activity');
                setActivityCharges(charges);
            }
        } catch (e) { console.error('Error fetching activity charges:', e); }
    }, [slug]);

    useEffect(() => { fetchActivityCharges(); }, [fetchActivityCharges]);

    // ─── HELPERS ────────────────────────────────────────

    const getFullName = (m: any) => {
        if (!m) return '';
        return `${m.first_name} ${m.middle_name ? m.middle_name + ' ' : ''}${m.last_name}${m.second_last_name ? ' ' + m.second_last_name : ''}`.trim();
    };

    const getMemberInitials = (member: any) => {
        if (!member) return '??';
        return `${(member.last_name || '?')[0]}${(member.first_name || '?')[0]}`.toUpperCase();
    };

    const getMemberShortName = (member: any) => {
        if (!member) return '??';
        return `${member.first_name || ''} ${member.last_name || ''}`.trim();
    };

    // ─── CUOTA ROWS FOR CURRENT MONTH ─────────────────

    const cuotaRows = useMemo(() => {
        const rows: any[] = [];
        const selectedYear = selectedActivityMonthDate.getFullYear();
        const selectedMonth = selectedActivityMonthDate.getMonth(); // 0-indexed

        // For each DB charge, check if the selected month falls within its payment window
        activityCharges.forEach(charge => {
            // period = first payment month (e.g. '2026-04:ea_abc12345')
            const basePeriod = charge.period.split(':')[0]; // strip activity suffix
            const [periodYear, periodMonth] = basePeriod.split('-').map(Number);
            const firstMonthDate = new Date(periodYear, periodMonth - 1, 1); // 0-indexed

            // due_date = final deadline date
            const dueDateObj = new Date(charge.due_date);
            const lastMonthDate = new Date(dueDateObj.getFullYear(), dueDateObj.getMonth(), 1);

            // Selected month as date (1st of month)
            const selectedMonthDate = new Date(selectedYear, selectedMonth, 1);

            // Check if selected month is within [firstMonth, lastMonth]
            if (selectedMonthDate < firstMonthDate || selectedMonthDate > lastMonthDate) return;

            const member = members.find(m => m.id === charge.user_id);

            // Extract activity info from notes
            const activityIdMatch = charge.notes?.match(/Actividad\s+([a-f0-9-]+)/i);
            const activityId = activityIdMatch?.[1];
            const activity = activities.find(a => a.id === activityId);
            const activityName = activity?.name || charge.notes?.split('(')[0]?.trim() || 'Actividad';

            // Parse assignment details from notes: "Name (3 Libras × $2.49)"
            const detailMatch = charge.notes?.match(/\((\d+\.?\d*)\s+(.+?)\s+×\s+\$(\d+\.?\d*)\)/);
            const quantity = detailMatch ? parseFloat(detailMatch[1]) : 0;
            const unitLabel = detailMatch ? detailMatch[2] : activity?.unitLabel || '';
            const pricePerUnit = detailMatch ? parseFloat(detailMatch[3]) : 0;

            // Calculate term info
            const totalMonths = (lastMonthDate.getFullYear() - firstMonthDate.getFullYear()) * 12 + (lastMonthDate.getMonth() - firstMonthDate.getMonth()) + 1;
            const currentMonthNum = (selectedYear - firstMonthDate.getFullYear()) * 12 + (selectedMonth - firstMonthDate.getMonth()) + 1;

            // Fine calculation
            const isPaid = charge.status === 'paid';
            const paidAmount = Number(charge.paid_amount || 0);
            const chargeAmount = Number(charge.amount);
            const hasPartial = paidAmount > 0 && !isPaid;
            const fineAmountStored = Number(charge.fine_amount || 0);

            let daysOverdue = 0;
            let fineAmount = 0;
            if (!isPaid && (charge.status === 'pending' || charge.status === 'partial')) {
                daysOverdue = calculateDaysOverdue(dueDateObj, currentTime);
                if (daysOverdue > 0) {
                    const fineConfig = getFineConfig('extra_activity', groupConfig);
                    fineAmount = calculateFineFromDays(chargeAmount, daysOverdue, fineConfig);
                }
            }

            rows.push({
                id: charge.id,
                chargeId: charge.id,
                activityName,
                activityId,
                member,
                memberId: charge.user_id,
                quantity,
                unitLabel,
                pricePerUnit,
                totalDebt: chargeAmount,
                amount: chargeAmount,
                status: isPaid ? 'paid' : daysOverdue > 0 ? 'overdue' : charge.status,
                dueDate: dueDateObj,
                cuotaNum: currentMonthNum,
                cuotaTotal: totalMonths,
                isPaid,
                paidAmount,
                hasPartial,
                daysOverdue,
                fineAmount: fineAmountStored > 0 ? fineAmountStored : fineAmount,
                fineAmountStored,
            });
        });

        return rows.filter(row => {
            if (!searchQuery) return true;
            const fullName = row.member ? getFullName(row.member).toLowerCase() : '';
            return fullName.includes(searchQuery.toLowerCase()) || row.activityName.toLowerCase().includes(searchQuery.toLowerCase());
        });
    }, [activityCharges, activities, members, selectedActivityMonthDate, searchQuery, currentTime, groupConfig]);

    // ─── ACTIVITY HANDLERS ──────────────────────────────

    const handleCreateActivity = async (data: {
        name: string; unitLabel: string; termMonths: number;
        paymentDeadlineDay: number; investmentCost: number;
        assignments: ActivityAssignment[];
    }) => {
        setSaving(true);
        try {
            const res = await fetch('/api/admin/extra-activities', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    groupId,
                    ...data,
                    simulatedDate: currentTime.toISOString(),
                }),
            });
            if (res.ok) {
                await fetchActivities();
                await fetchCapital();
                await fetchActivityCharges();
                setShowCreateModal(false);
            }
        } catch (e) { console.error('Error creating activity:', e); }
        finally { setSaving(false); }
    };

    const handleUpdateActivity = async (data: {
        name: string; unitLabel: string; termMonths: number;
        paymentDeadlineDay: number; investmentCost: number;
        assignments: ActivityAssignment[];
    }) => {
        if (!editingActivity) return;
        setSaving(true);
        try {
            const res = await fetch(`/api/admin/extra-activities/${editingActivity.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    groupId,
                    ...data,
                    simulatedDate: currentTime.toISOString(),
                }),
            });
            if (res.ok) {
                await fetchActivities();
                await fetchCapital();
                await fetchActivityCharges();
                setEditingActivity(null);
            }
        } catch (e) { console.error('Error updating activity:', e); }
        finally { setSaving(false); }
    };

    const handleDeleteActivity = async (activityId: string) => {
        try {
            const res = await fetch(`/api/admin/extra-activities/${activityId}`, { method: 'DELETE' });
            if (res.ok) {
                await fetchActivities();
                await fetchCapital();
                await fetchActivityCharges();
                setActivityToDelete(null);
            }
        } catch (e) { console.error('Error deleting activity:', e); }
    };

    // ─── RENDER ─────────────────────────────────────────

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-6 mb-8 w-full">
                <div className="flex flex-col gap-4 w-full xl:w-auto">
                    <div>
                        <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                            <PartyPopper className="w-8 h-8 text-emerald-600" />
                            Gestión de Actividades Extra
                        </h2>
                        <p className="text-slate-500 font-medium mt-1">Administra ventas, rifas y actividades grupales con cobros mensuales</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                        <div className="relative group w-full sm:w-80">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
                            <input
                                type="text"
                                placeholder="Buscar por socio o actividad..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-12 pr-6 py-3 bg-white border border-slate-200 rounded-2xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all shadow-sm"
                            />
                        </div>
                        <div className="flex items-center gap-3">
                            <button
                                onClick={() => setShowHistoryModal(true)}
                                className="flex items-center gap-2 bg-white text-slate-700 hover:text-slate-900 border border-slate-200 px-6 py-3 rounded-2xl font-bold shadow-sm hover:shadow-md hover:border-slate-300 transition-all active:scale-95"
                            >
                                <HistoryIcon className="w-5 h-5 text-slate-400" />
                                Historial
                            </button>

                            <button
                                onClick={() => setShowCreateModal(true)}
                                className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-6 py-3 rounded-2xl font-black shadow-xl shadow-slate-900/20 transition-all hover:scale-[1.02] active:scale-95"
                            >
                                <Plus className="w-5 h-5" />
                                Generar nueva actividad
                            </button>
                        </div>
                    </div>
                </div>
            </div>


            {/* Month Navigation + Table */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                    <button
                        onClick={() => navigateActivityMonth('prev')}
                        className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>

                    <div className="flex flex-col items-center">
                        <h3 className="text-lg font-bold text-slate-800 gap-2 flex items-center capitalize">
                            <PartyPopper className="w-5 h-5 text-emerald-600" />
                            {selectedActivityMonthDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}
                        </h3>
                    </div>

                    <button
                        onClick={() => navigateActivityMonth('next')}
                        className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800"
                    >
                        <ArrowLeft className="w-5 h-5 rotate-180" />
                    </button>
                </div>

                {/* Table */}
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-slate-50/50 border-y border-slate-100">
                                <th className="py-5 px-8 text-[11px] font-black text-slate-400 uppercase tracking-widest">Socio</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest">Actividad</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Cuota</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Detalle</th>
                                <th className="py-5 px-8 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Pendiente</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Estado</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {cuotaRows.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="py-24 text-center">
                                        <div className="flex flex-col items-center opacity-30">
                                            <PartyPopper className="w-16 h-16 mb-4 text-slate-400" />
                                            <p className="text-xl font-bold text-slate-600">Sin cuotas para este mes</p>
                                            <p className="text-sm font-medium text-slate-400">No hay cuotas de actividades extra para este período</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                cuotaRows.map((row) => {
                                    const avatarColor = row.member ? getAvatarColor(row.member.first_name || '', row.member.last_name || '') : 'bg-slate-100 text-slate-600';
                                    const isPaid = row.isPaid;
                                    const isOverdue = row.status === 'overdue';
                                    const hasFine = row.fineAmount > 0;
                                    const paidWithFine = isPaid && row.fineAmountStored > 0;

                                    return (
                                        <tr key={row.id} className="hover:bg-slate-50/80 transition-all cursor-default group">
                                            <td className="py-6 px-8">
                                                <div className="flex items-center gap-4">
                                                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-sm shadow-sm border-2 border-white shrink-0 ${avatarColor}`}>
                                                        {row.member ? getMemberInitials(row.member) : '??'}
                                                    </div>
                                                    <div>
                                                        <div className="font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
                                                            {row.member ? getFullName(row.member) : 'Desconocido'}
                                                        </div>
                                                        <div className="text-[11px] font-bold text-slate-400 mt-0.5">
                                                            {row.quantity} {row.unitLabel} × ${row.pricePerUnit.toFixed(2)}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>

                                            <td className="py-5 px-6">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-7 h-7 rounded-lg bg-indigo-50 flex items-center justify-center">
                                                        <Tag className="w-3.5 h-3.5 text-indigo-500" />
                                                    </div>
                                                    <span className="text-sm font-bold text-slate-700">{row.activityName}</span>
                                                </div>
                                            </td>

                                            <td className="py-5 px-6 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className="text-[11px] font-bold text-indigo-500">
                                                        Cuota {row.cuotaNum}/{row.cuotaTotal}
                                                    </span>
                                                </div>
                                            </td>

                                            <td className="py-5 px-6 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className={`text-sm font-black ${isPaid ? 'text-slate-400' : 'text-slate-700'}`}>
                                                        ${row.amount.toFixed(2)}
                                                    </span>
                                                    {row.hasPartial && (
                                                        <div className="mt-0.5 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 rounded border border-emerald-100 whitespace-nowrap">
                                                            Abonado: ${row.paidAmount.toFixed(2)}
                                                        </div>
                                                    )}
                                                </div>
                                            </td>

                                            <td className="py-5 px-8 text-center">
                                                <span className={`text-sm font-black ${isPaid ? 'text-emerald-600' : 'text-slate-900'}`}>
                                                    ${isPaid ? '0.00' : row.amount.toFixed(2)}
                                                </span>
                                            </td>

                                            <td className="py-5 px-6 text-center">
                                                <div className="flex flex-col items-center gap-1">
                                                    {isPaid ? (
                                                        <div className="flex flex-col items-center gap-1">
                                                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-emerald-50 text-emerald-600 border border-emerald-100">
                                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                                PAGADO
                                                            </span>
                                                            {paidWithFine && (
                                                                <div className="bg-amber-50 text-amber-600 text-[8px] font-black px-1 py-0.5 rounded-md border border-amber-100 whitespace-nowrap">
                                                                    Multa: +${row.fineAmountStored.toFixed(2)}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : isOverdue ? (
                                                        <div className="flex flex-col items-center gap-1">
                                                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-rose-50 text-rose-600 border border-rose-100">
                                                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                                                ATRASADO
                                                            </span>
                                                            {hasFine && (
                                                                <button
                                                                    onClick={() => setFineExplanation({
                                                                        show: true,
                                                                        chargeType: 'Actividad Extra',
                                                                        amount: row.amount,
                                                                        dueDate: row.dueDate.toISOString(),
                                                                        daysOverdue: row.daysOverdue,
                                                                        fineType: getFineConfig('extra_activity', groupConfig).fineType || 'none',
                                                                        fineAmount: row.fineAmount,
                                                                        memberName: row.member ? getFullName(row.member) : 'Desconocido'
                                                                    })}
                                                                    className="text-[10px] font-bold text-rose-500 whitespace-nowrap hover:underline cursor-pointer"
                                                                >
                                                                    +${row.fineAmount.toFixed(2)} multa
                                                                </button>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-amber-50 text-amber-600 border border-amber-100">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                                            PENDIENTE
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* History Modal */}
            {showHistoryModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowHistoryModal(false)}>
                    <div
                        className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-white">
                            <div>
                                <h2 className="text-xl font-black text-slate-900 flex items-center gap-3">
                                    <div className="p-2 bg-slate-100 rounded-xl">
                                        <HistoryIcon className="w-5 h-5 text-slate-600" />
                                    </div>
                                    Historial de Actividades
                                </h2>
                                <p className="text-xs font-bold text-slate-400 mt-1 ml-12">{activities.length} actividad{activities.length !== 1 ? 'es' : ''} registrada{activities.length !== 1 ? 's' : ''}</p>
                            </div>
                            <button onClick={() => setShowHistoryModal(false)} className="p-2 hover:bg-slate-100 rounded-xl transition-colors">
                                <XCircle className="w-6 h-6 text-slate-400" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50/50">
                            {activities.length === 0 ? (
                                <div className="text-center py-16">
                                    <PartyPopper className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                                    <p className="text-slate-400 font-bold">No hay actividades registradas</p>
                                </div>
                            ) : (() => {
                                const activeGroup = activities.filter(a => a.status === 'active');
                                const completedGroup = activities.filter(a => a.status !== 'active');

                                const renderCard = (activity: ExtraActivity) => {
                                    const totalRevenue = activity.assignments.reduce((sum, a) => sum + (a.quantity * a.pricePerUnit), 0);
                                    const profit = totalRevenue - activity.investmentCost;
                                    const isActive = activity.status === 'active';

                                    return (
                                        <div key={activity.id} className={`group rounded-2xl border transition-all hover:shadow-md ${isActive ? 'bg-white border-emerald-200 border-l-4 border-l-emerald-500 shadow-sm' : 'bg-slate-50/80 border-slate-200 opacity-75 hover:opacity-100'}`}>
                                            <div className="p-5">
                                                <div className="flex items-start justify-between mb-3">
                                                    <div>
                                                        <h4 className="font-black text-slate-900 text-lg">{activity.name}</h4>
                                                        <div className="flex items-center gap-2 mt-1">
                                                            <Calendar className="w-3 h-3 text-slate-400" />
                                                            <span className="text-[11px] font-bold text-slate-400">
                                                                {activity.createdAt.toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                                                            </span>
                                                            <span className="text-[11px] font-bold text-slate-300">•</span>
                                                            <span className="text-[11px] font-bold text-indigo-500">{activity.unitLabel}</span>
                                                            <span className="text-[11px] font-bold text-slate-300">•</span>
                                                            <span className="text-[11px] font-bold text-slate-400">{activity.termMonths} {activity.termMonths === 1 ? 'mes' : 'meses'} plazo</span>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <span className={`px-3 py-1 rounded-full text-xs font-black ${isActive ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-slate-100 text-slate-500 border border-slate-200'}`}>
                                                            {isActive ? 'ACTIVA' : 'COMPLETADA'}
                                                        </span>
                                                        {isActive && (
                                                            <button
                                                                onClick={() => { setShowHistoryModal(false); setEditingActivity(activity); }}
                                                                className="p-2 text-blue-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all"
                                                                title="Editar"
                                                            >
                                                                <Pencil className="w-4 h-4" />
                                                            </button>
                                                        )}
                                                        <button
                                                            onClick={() => setActivityToDelete({ id: activity.id, name: activity.name })}
                                                            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
                                                            title="Eliminar"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-4 gap-3">
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Inversión</p>
                                                        <p className="text-sm font-black text-slate-800">${activity.investmentCost.toFixed(2)}</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Ingresos</p>
                                                        <p className="text-sm font-black text-indigo-600">${totalRevenue.toFixed(2)}</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Ganancia</p>
                                                        <p className={`text-sm font-black ${profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>${profit.toFixed(2)}</p>
                                                    </div>
                                                    <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Miembros</p>
                                                        <p className="text-sm font-black text-slate-800">{activity.assignments.length}</p>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                };

                                return (
                                    <>
                                        {activeGroup.length > 0 && (
                                            <div>
                                                <div className="flex items-center gap-2 mb-3">
                                                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                                    <span className="text-[11px] font-black text-emerald-700 uppercase tracking-widest">Actividades Activas</span>
                                                    <span className="text-[10px] font-bold text-emerald-500 bg-emerald-50 px-2 py-0.5 rounded-full">{activeGroup.length}</span>
                                                </div>
                                                <div className="space-y-3">
                                                    {activeGroup.map(a => renderCard(a))}
                                                </div>
                                            </div>
                                        )}

                                        {activeGroup.length > 0 && completedGroup.length > 0 && (
                                            <div className="flex items-center gap-3">
                                                <div className="flex-1 h-px bg-slate-200" />
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Finalizadas</span>
                                                <div className="flex-1 h-px bg-slate-200" />
                                            </div>
                                        )}

                                        {completedGroup.length > 0 && (
                                            <div>
                                                {activeGroup.length === 0 && (
                                                    <div className="flex items-center gap-2 mb-3">
                                                        <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                                                        <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Actividades Finalizadas</span>
                                                        <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{completedGroup.length}</span>
                                                    </div>
                                                )}
                                                <div className="space-y-2">
                                                    {completedGroup.map(a => renderCard(a))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                </div>
            )}

            {/* Create Activity Modal */}
            {(showCreateModal || editingActivity) && (
                <CreateActivityModal
                    members={members}
                    currentTime={currentTime}
                    capitalDisponible={capitalDisponible}
                    getAvatarColor={getAvatarColor}
                    onClose={() => { setShowCreateModal(false); setEditingActivity(null); }}
                    onCreate={editingActivity ? handleUpdateActivity : handleCreateActivity}
                    saving={saving}
                    editingActivity={editingActivity}
                />
            )}

            {/* Delete Confirmation */}
            {activityToDelete && (
                <ConfirmationModal
                    isOpen={true}
                    onClose={() => setActivityToDelete(null)}
                    onConfirm={() => handleDeleteActivity(activityToDelete.id)}
                    title="Eliminar Actividad"
                    message={`¿Estás seguro de eliminar "${activityToDelete.name}"? Se eliminarán todos los cobros pendientes asociados.`}
                    confirmText="Eliminar"
                    cancelText="Cancelar"
                    type="danger"
                />
            )}

            {/* Fine Explanation Modal */}
            <FineExplanationModal
                fineExplanation={fineExplanation}
                onClose={() => setFineExplanation(null)}
                groupConfig={groupConfig}
            />
        </div>
    );
}

// ─── CREATE ACTIVITY MODAL ───────────────────────────────────────

function CreateActivityModal({
    members,
    currentTime,
    capitalDisponible,
    getAvatarColor,
    onClose,
    onCreate,
    saving,
    editingActivity,
}: {
    members: any[];
    currentTime: Date;
    capitalDisponible: number;
    getAvatarColor: (first: string, last: string) => string;
    onClose: () => void;
    onCreate: (data: { name: string; unitLabel: string; termMonths: number; paymentDeadlineDay: number; investmentCost: number; assignments: ActivityAssignment[] }) => void;
    saving: boolean;
    editingActivity?: ExtraActivity | null;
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

    const normalize = (str: string) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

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
    // For editing, allow the current investment since it's already deducted; for new, check against capital
    const maxCapital = isEditing ? capitalDisponible + (editingActivity?.investmentCost || 0) : capitalDisponible;
    const exceedsCapital = investmentVal > maxCapital && maxCapital > 0;
    const canProceed = name.trim() && parseInt(paymentDeadlineDay) > 0 && parseInt(paymentDeadlineDay) <= 30 && assignments.length > 0 && assignments.every(a => a.quantity > 0 && a.pricePerUnit > 0) && !exceedsCapital;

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
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-300" onClick={e => e.stopPropagation()}>
                {/* Header */}
                <div className="bg-white px-8 py-5 border-b border-slate-100 flex justify-between items-center shrink-0">
                    <div className="flex items-center gap-4">
                        <div>
                            <h3 className="text-xl font-black text-slate-800 tracking-tight flex items-center gap-3">
                                <div className="p-2 bg-emerald-50 rounded-lg"><PartyPopper className="w-6 h-6 text-emerald-600" /></div>
                                {isEditing ? 'Editar Actividad' : 'Nueva Actividad'}
                            </h3>
                            <p className="text-sm text-slate-500 font-medium mt-1 ml-1">{isEditing ? 'Modifica la configuración y participantes' : 'Configura la actividad y asigna miembros'}</p>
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
                            <div className="grid grid-cols-3 gap-4">
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Plazo de Pago</label>
                                    <div className="relative">
                                        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                        <input type="number" value={termMonths} onChange={e => setTermMonths(e.target.value)} min="1" max="24"
                                            className="w-full pl-10 pr-16 py-3 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">meses</span>
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Día Límite</label>
                                    <div className="relative">
                                        <input type="number" value={paymentDeadlineDay} onChange={e => setPaymentDeadlineDay(e.target.value)} min="1" max="30"
                                            className="w-full px-4 py-3 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">del mes</span>
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Inversión ($)</label>
                                    <div className="relative">
                                        <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                        <input type="number" value={investmentCost} onChange={e => setInvestmentCost(e.target.value)} placeholder="0.00" step="0.01"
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
                                        <input type="number" value={bulkQuantity} onChange={e => setBulkQuantity(e.target.value)} placeholder="Ej: 2" min="0" step="0.5"
                                            className="w-full px-3 py-2.5 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                    </div>
                                    <button onClick={applyBulkQuantity} disabled={!bulkQuantity || assignments.length === 0}
                                        className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-black hover:bg-black transition-all disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap shadow-sm hover:shadow-md active:scale-95">Aplicar</button>
                                </div>
                                <div className="flex gap-2 items-end">
                                    <div className="flex-1">
                                        <label className="text-[9px] font-bold text-slate-400 uppercase mb-1 block">Precio por Unidad ($)</label>
                                        <input type="number" value={bulkPrice} onChange={e => setBulkPrice(e.target.value)} placeholder="Ej: 2.50" min="0" step="0.01"
                                            className="w-full px-3 py-2.5 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                    </div>
                                    <button onClick={applyBulkPrice} disabled={!bulkPrice || assignments.length === 0}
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
                                                <button onClick={toggleAll} className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${allSelected ? 'bg-emerald-500 border-emerald-500' : 'border-slate-300 hover:border-emerald-400'}`}>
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
                                                        <button onClick={() => toggleMember(member.id)} className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${sel ? 'bg-emerald-500 border-emerald-500' : 'border-slate-300 hover:border-emerald-400'}`}>
                                                            {sel && <CheckCircle2 className="w-4 h-4 text-white" />}
                                                        </button>
                                                    </td>
                                                    <td className="py-4 px-6">
                                                        <div className="flex items-center gap-4">
                                                            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black text-sm shadow-sm border-2 border-white shrink-0 ${getAvatarColor(member.first_name || '', member.last_name || '')}`}>{getMemberInitials(member)}</div>
                                                            <div className="font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
                                                                {(`${member.last_name || ''} ${member.second_last_name || ''} ${member.first_name || ''} ${member.middle_name || ''}`).replace(/\s+/g, ' ').trim()}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        {sel ? (
                                                            <input type="number" value={a?.quantity || ''} onChange={e => updateAssignment(member.id, 'quantity', parseFloat(e.target.value) || 0)} min="0" step="0.5"
                                                                className="w-20 mx-auto px-3 py-2 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 text-center focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                                                        ) : <span className="text-slate-200">—</span>}
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        {sel ? (
                                                            <input type="number" value={a?.pricePerUnit || ''} onChange={e => updateAssignment(member.id, 'pricePerUnit', parseFloat(e.target.value) || 0)} min="0" step="0.01" placeholder="0.00"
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
                            <div className="grid grid-cols-3 gap-3">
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
