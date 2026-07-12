import React, { useState, useMemo } from 'react';
import {
    Banknote,
    Plus,
    Search,
    Filter,
    ChevronRight,
    Clock,
    CheckCircle2,
    XCircle,
    MoreVertical,
    Trash2,
    History as HistoryIcon,
    RefreshCw,
    Info,
    Wallet,
    TrendingUp,
    AlertCircle,
    ArrowRight,
    Users,
    ArrowLeft,
    Calendar,
    DollarSign
} from 'lucide-react';
import { toast } from 'sonner';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { LoanRestructureModal } from './LoanRestructureModal';
import { calculateFine, calculateDaysOverdue, computeLoanSplit } from '@/utils/financialUtils';

interface LoansTabProps {
    loans: any[];
    fees: any[];
    liquidity: { totalPaid: number; totalApproved: number; availableLiquidity: number };
    members: any[];
    groupConfig: any;
    currentTime: Date;
    selectedLoanMonthDate: Date;
    navigateLoanMonth: (direction: 'prev' | 'next') => void;
    handleLoanRequest: (data: any) => Promise<void>;
    handleRestructureSuccess: () => void;

    handleDeleteLoan: () => Promise<void>;
    loanToDelete: any;
    setLoanToDelete: (loan: any) => void;
    loading: boolean;
    handleTogglePayCharge?: (id: string, status: string, amount: number, fine: number, type: string) => void;
    setFineExplanation: (exp: any) => void;
    getAvatarColor: (first: string, last: string) => string;
}

export default function LoansTab({
    loans,
    fees,
    liquidity,
    members,
    groupConfig,
    currentTime,
    selectedLoanMonthDate,
    navigateLoanMonth,
    handleLoanRequest,
    handleRestructureSuccess,

    handleDeleteLoan,
    loanToDelete,
    setLoanToDelete,
    loading,
    handleTogglePayCharge,
    setFineExplanation,
    getAvatarColor
}: LoansTabProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [showRequestModal, setShowRequestModal] = useState(false);
    const [showHistory, setShowHistory] = useState(false);

    // Request Form State
    const [requestData, setRequestData] = useState({
        userId: '',
        amount: '',
        termMonths: '1'
    });

    const [memberSearch, setMemberSearch] = useState('');
    const [isMemberDropdownOpen, setIsMemberDropdownOpen] = useState(false);

    // Auto-focus search input
    React.useEffect(() => {
        if (showRequestModal && !requestData.userId) {
            const timer = setTimeout(() => {
                const input = document.querySelector('input[placeholder="Buscar socio..."]') as HTMLInputElement;
                if (input) input.focus();
            }, 100);
            return () => clearTimeout(timer);
        }
    }, [showRequestModal, requestData.userId]);

    // Confirmation Modal State
    const [showLiquidityConfirm, setShowLiquidityConfirm] = useState(false);
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [pendingLoanData, setPendingLoanData] = useState<any>(null);
    const [restructuringLoan, setRestructuringLoan] = useState<any>(null);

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

    const getFamilyInfo = (member: any) => {
        const isHead = members.some(m => m.family_head_id === member.id);
        const dependents = members.filter(m => m.family_head_id === member.id);
        const head = member.family_head_id ? members.find((m: any) => m.id === member.family_head_id) : null;
        const hasFamily = isHead || !!member.family_head_id;
        return { isHead, dependents, head, hasFamily };
    };

    const filteredMembersForDropdown = useMemo(() => {
        const normalize = (str: string) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        const search = normalize(memberSearch);

        return members.filter(m => {
            const full = normalize(`${m.first_name || ''} ${m.last_name || ''} ${m.middle_name || ''} ${m.second_last_name || ''}`);
            const cedula = (m.cedula || '').toLowerCase();
            return full.includes(search) || cedula.includes(search);
        }).sort((a, b) => {
            const nameA = `${a.last_name} ${a.first_name}`.toLowerCase();
            const nameB = `${b.last_name} ${b.first_name}`.toLowerCase();
            return nameA.localeCompare(nameB);
        });
    }, [members, memberSearch]);

    const periodKey = `${selectedLoanMonthDate.getFullYear()}-${String(selectedLoanMonthDate.getMonth() + 1).padStart(2, '0')}`;

    // CUOTAS: Filter loan_payment charges for the selected month period
    const cuotaRows = useMemo(() => {
        // Optimization: Create a members map for O(1) lookups
        const memberMap = new Map(members.map(m => [m.id, m]));
        // Optimization: Create a loans map for O(1) lookups
        const loansMap = new Map(loans.map(l => [l.id, l]));
        // Optimization: Create a user-to-active-loan map
        const userActiveLoanMap = new Map();
        loans.forEach(l => {
            if (l.status === 'active' || l.status === 'approved') {
                userActiveLoanMap.set(l.user_id, l);
            }
        });

        // Préstamos viejos: un solo cargo 'loan_payment' combinado (capital+interés).
        const legacyRows = fees
            .filter(f => f.type === 'loan_payment' && f.period === periodKey)
            .map(charge => {
                const member = memberMap.get(charge.user_id);
                // Find the associated loan from the new loan_id or fallback to notes (contains loan ID)
                const loanId = charge.loan_id || charge.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
                const loan = loanId ? loansMap.get(loanId) : userActiveLoanMap.get(charge.user_id);
                // paid_amount puede incluir multa ya cobrada (fine_amount) -- restarla evita
                // confundir "multa preservada" con "base ya pagada" (mismo criterio que
                // SuspensionTab/charges.service.ts).
                const paidBase = Number(charge.paid_amount || 0) - Number(charge.fine_amount || 0);
                const remaining = Math.max(0, Number(charge.amount) - paidBase);

                return {
                    chargeId: charge.id,
                    interestChargeId: undefined as string | undefined,
                    userId: charge.user_id,
                    member,
                    amount: Number(charge.amount),
                    remaining,
                    capRemaining: remaining,
                    intRemaining: 0,
                    paidBase: Math.max(0, paidBase),
                    status: charge.status === 'paid' ? 'paid' : (paidBase > 0 ? 'partial' : 'pending'),
                    fine: Number(charge.fine_amount || 0),
                    notes: charge.notes || '',
                    loanId: loan?.id,
                    loanAmount: loan ? Number(loan.amount) : 0,
                    loanTermMonths: loan?.term_months || 0,
                    loanInterestRate: loan ? Number(loan.interest_rate) : 0,
                    dueDate: charge.due_date ? new Date(charge.due_date) : new Date(),
                };
            });

        // Préstamos nuevos: capital e interés son cargos independientes (ver
        // LoansService.createLoan) -- se emparejan por loan_id para seguir mostrando una
        // sola fila por cuota, pero pagables por separado (ver handleRowTogglePay).
        const newCapitalCharges = fees.filter(f => f.type === 'loan_capital' && f.period === periodKey);
        const newInterestByLoan = new Map(
            fees
                .filter(f => f.type === 'loan_interest' && f.period === periodKey)
                .map(f => [f.loan_id || f.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1], f])
        );
        const splitRows = newCapitalCharges.map(capCharge => {
            const loanId = capCharge.loan_id || capCharge.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
            const intCharge = loanId ? newInterestByLoan.get(loanId) : undefined;
            const member = memberMap.get(capCharge.user_id);
            const loan = loanId ? loansMap.get(loanId) : userActiveLoanMap.get(capCharge.user_id);
            const bothPaid = capCharge.status === 'paid' && (!intCharge || intCharge.status === 'paid');
            // Igual que en legacyRows: paid_amount puede traer multa preservada (fine_amount)
            // mezclada -- restarla antes de sumar capital+interés para no subestimar lo
            // pendiente cuando un traspaso de ahorro (Suspensión) dejó el cargo en 'partial'.
            const capPaidBase = Number(capCharge.paid_amount || 0) - Number(capCharge.fine_amount || 0);
            const intPaidBase = Number(intCharge?.paid_amount || 0) - Number(intCharge?.fine_amount || 0);
            const totalAmount = Number(capCharge.amount) + Number(intCharge?.amount || 0);
            const paidBase = capPaidBase + intPaidBase;
            const remaining = Math.max(0, totalAmount - paidBase);
            // Remanente real por cargo (no el teórico de computeLoanSplit) -- necesario para
            // que "Pagar" en un cargo 'partial' no vuelva a cobrar lo que un traspaso de
            // ahorro (Suspensión) ya cubrió (updateChargeStatus suma paidAmount al existente,
            // así que mandar el monto teórico completo sobre-pagaría por el remanente ya
            // aplicado).
            const capRemaining = Math.max(0, Number(capCharge.amount) - capPaidBase);
            const intRemaining = Math.max(0, Number(intCharge?.amount || 0) - intPaidBase);

            return {
                chargeId: capCharge.id,
                interestChargeId: intCharge?.id,
                userId: capCharge.user_id,
                member,
                amount: totalAmount,
                remaining,
                capRemaining,
                intRemaining,
                paidBase: Math.max(0, paidBase),
                status: bothPaid ? 'paid' : (paidBase > 0 ? 'partial' : 'pending'),
                fine: Number(capCharge.fine_amount || 0) + Number(intCharge?.fine_amount || 0),
                notes: capCharge.notes || '',
                loanId: loan?.id,
                loanAmount: loan ? Number(loan.amount) : 0,
                loanTermMonths: loan?.term_months || 0,
                loanInterestRate: loan ? Number(loan.interest_rate) : 0,
                dueDate: capCharge.due_date ? new Date(capCharge.due_date) : new Date(),
            };
        });

        const loanCharges = [...legacyRows, ...splitRows];

        const lowerSearch = searchQuery.toLowerCase();
        return loanCharges.filter(row => {
            if (!row.member) return false;
            const fullName = `${row.member.first_name || ''} ${row.member.last_name || ''}`.toLowerCase();
            const matchesSearch = fullName.includes(lowerSearch);
            if (statusFilter === 'all') return matchesSearch;
            return matchesSearch && row.status === statusFilter;
        });
    }, [fees, members, loans, periodKey, searchQuery, statusFilter]);

    // Fila de préstamo nuevo (capital+interés independientes): paga/revierte los DOS
    // cargos por separado, cada uno con su propio monto y multa (la multa nunca va sobre
    // el capital). Fila vieja (loan_payment combinado): un solo cargo, como siempre.
    const handleRowTogglePay = (row: (typeof cuotaRows)[number], capitalAmount: number, interestAmount: number, fine: number) => {
        // Pagar/deshacer usa el remanente REAL del cargo (row.capRemaining/intRemaining/
        // remaining), no el teórico de computeLoanSplit (capitalAmount/interestAmount) --
        // updateChargeStatus suma lo que se le mande al paid_amount existente, así que un
        // cargo 'partial' (ya cubierto en parte por un traspaso de ahorro de Suspensión)
        // se sobre-pagaría si se le manda el monto completo de nuevo.
        if (row.interestChargeId) {
            handleTogglePayCharge?.(row.chargeId, row.status, row.capRemaining, 0, 'loan_capital');
            handleTogglePayCharge?.(row.interestChargeId, row.status, row.intRemaining, fine, 'loan_interest');
        } else {
            handleTogglePayCharge?.(row.chargeId, row.status, row.remaining, fine, 'loan_payment');
        }
    };

    const activeLoansCount = loans.filter(l => l.status === 'active' || l.status === 'approved').length;

    // Sorted loans for history: active first (most pending cuotas first), finished last
    const sortedLoans = useMemo(() => {
        const statusOrder: Record<string, number> = { active: 0, approved: 1, pending: 2, paid: 3, rejected: 4 };

        // Optimization: Precompute paid installments per loan using a Map
        const paidCountsMap = new Map<string, number>();
        fees.forEach(f => {
            // loan_capital cuenta como "1 cuota paga" igual que loan_payment (viejo) --
            // el capital es 1 cargo por período tanto en el modelo viejo como en el nuevo,
            // así que sirve como ancla de progreso sin contar loan_interest aparte.
            if ((f.type === 'loan_payment' || f.type === 'loan_capital') && f.status === 'paid') {
                const loanId = f.loan_id || f.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
                if (loanId) {
                    paidCountsMap.set(loanId, (paidCountsMap.get(loanId) || 0) + 1);
                }
            }
        });

        return [...loans].sort((a, b) => {
            const orderA = statusOrder[a.status] ?? 99;
            const orderB = statusOrder[b.status] ?? 99;
            if (orderA !== orderB) return orderA - orderB;

            // Within same status group, sort by pending cuotas descending (most pending first)
            const paidA = paidCountsMap.get(a.id) || 0;
            const paidB = paidCountsMap.get(b.id) || 0;
            const pendingA = (a.term_months || 0) - paidA;
            const pendingB = (b.term_months || 0) - paidB;

            if (pendingA !== pendingB) return pendingB - pendingA;
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
    }, [loans, fees]);

    const onSubmitRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!requestData.userId || !requestData.amount) {
            toast.error('Por favor completa los campos obligatorios');
            return;
        }

        const amountNum = parseFloat(requestData.amount);
        const data = {
            ...requestData,
            amount: amountNum,
            termMonths: parseInt(requestData.termMonths),
            interestRate: parseFloat(groupConfig.loans?.interestRate || '0'),
            simulatedDate: currentTime.toISOString()
        };

        if (amountNum > liquidity.availableLiquidity) {
            setPendingLoanData(data);
            setShowLiquidityConfirm(true);
            return;
        }

        await handleLoanRequest(data);
        setShowRequestModal(false);
        setRequestData({ userId: '', amount: '', termMonths: '1' });
    };

    const confirmLiquidityLoan = async () => {
        if (!pendingLoanData) return;
        await handleLoanRequest(pendingLoanData);
        setShowLiquidityConfirm(false);
        setPendingLoanData(null);
        setShowRequestModal(false);
        setRequestData({ userId: '', amount: '', termMonths: '1' });
    };

    return (
        <div className="space-y-6">
            {/* Header Actions - Expanded */}
            <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-6 mb-8 w-full">
                <div className="flex flex-col gap-4 w-full xl:w-auto">
                    <div>
                        <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                            <Banknote className="w-8 h-8 text-emerald-600" />
                            Gestión de Préstamos
                        </h2>
                        <p className="text-slate-500 font-medium mt-1">Administra solicitudes y cobros de préstamos activos</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                        <div className="relative group w-full sm:w-80">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
                            <input
                                type="text"
                                placeholder="Buscar por socio..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-12 pr-6 py-3 bg-white border border-slate-200 rounded-2xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all shadow-sm"
                            />
                        </div>
                        <div className="flex items-center gap-3">
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="bg-white text-slate-700 hover:text-slate-900 border border-slate-200 px-4 py-3 rounded-2xl font-bold shadow-sm hover:shadow-md hover:border-slate-300 transition-all focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                            >
                                <option value="all">Todas las Cuotas</option>
                                <option value="pending">Pendientes</option>
                                <option value="partial">Parciales</option>
                                <option value="paid">Pagadas</option>
                            </select>



                            <button
                                onClick={() => setShowHistoryModal(true)}
                                className="flex items-center gap-2 bg-white text-slate-700 hover:text-slate-900 border border-slate-200 px-6 py-3 rounded-2xl font-bold shadow-sm hover:shadow-md hover:border-slate-300 transition-all active:scale-95"
                            >
                                <HistoryIcon className="w-5 h-5 text-slate-400" />
                                Historial
                            </button>

                            <button
                                onClick={() => setShowRequestModal(true)}
                                className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-6 py-3 rounded-2xl font-black shadow-xl shadow-slate-900/20 transition-all hover:scale-[1.02] active:scale-95"
                            >
                                <Plus className="w-5 h-5" />
                                Generar Préstamo
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Liquidity & Summary Cards */}


            {/* Main Content Card (Month Nav + Table) */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                    <button
                        onClick={() => navigateLoanMonth('prev')}
                        className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>

                    <div className="flex flex-col items-center">
                        <h3 className="text-lg font-bold text-slate-800 gap-2 flex items-center capitalize">
                            <Banknote className="w-5 h-5 text-emerald-600" />
                            {selectedLoanMonthDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}
                        </h3>
                        {cuotaRows.length > 0 && cuotaRows[0]?.dueDate && (
                            <span className="text-[11px] font-bold text-slate-400 mt-0.5">
                                Vencimiento: {cuotaRows[0].dueDate.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </span>
                        )}
                    </div>

                    <button
                        onClick={() => navigateLoanMonth('next')}
                        className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800"
                    >
                        <ArrowLeft className="w-5 h-5 rotate-180" />
                    </button>
                </div>

                {/* CUOTAS TABLE */}
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-slate-50/50 border-y border-slate-100">
                                <th className="py-5 px-8 text-[11px] font-black text-slate-400 uppercase tracking-widest">Socio</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Capital</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Interés</th>
                                <th className="py-5 px-8 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Pendiente</th>
                                <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">Estado de Pago</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {loading ? (
                                <tr>
                                    <td colSpan={5} className="py-24 text-center">
                                        <div className="flex flex-col items-center opacity-50 animate-pulse">
                                            <div className="w-8 h-8 rounded-full bg-slate-200 mb-4"></div>
                                            <p className="text-sm font-bold text-slate-400">Cargando datos...</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : cuotaRows.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="py-24 text-center">
                                        <div className="flex flex-col items-center opacity-30">
                                            <Banknote className="w-16 h-16 mb-4 text-slate-400" />
                                            <p className="text-xl font-bold text-slate-600">Sin cuotas pendientes</p>
                                            <p className="text-sm font-medium text-slate-400">No hay cuotas de préstamo para este mes</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                cuotaRows.map((row) => {
                                    // "Cuota" (préstamos viejos) o "Capital"/"Interés" (préstamos
                                    // nuevos, cargos independientes) -- mismo número de cuota.
                                    const cuotaMatch = row.notes.match(/(?:Cuota|Capital|Interés)\s+(\d+)\/(\d+)/);
                                    const cuotaNum = cuotaMatch ? cuotaMatch[1] : '?';
                                    const cuotaTotal = cuotaMatch ? cuotaMatch[2] : '?';
                                    const memberInitials = row.member ? getMemberInitials(row.member) : '??';

                                    // Calculations for separate columns
                                    const { capitalPerMonth: capital, interestPerMonth: interest } = computeLoanSplit({
                                        amount: row.loanAmount, interest_rate: row.loanInterestRate, term_months: row.loanTermMonths,
                                    });

                                    // Dynamic Fine Calculation (Based on INTEREST only, per user request)
                                    const calculatedFine = calculateFine(
                                        interest, // Changed from row.amount to interest
                                        row.dueDate,
                                        'loan_payment',
                                        groupConfig,
                                        currentTime
                                    );

                                    const daysOverdue = calculateDaysOverdue(row.dueDate, currentTime);

                                    // Use calculated fine if pending, otherwise use stored fine (if paid)
                                    // ideally stored fine should match calculation if just paid, but for historical paid items use row.fine
                                    const displayFine = row.status === 'paid' ? row.fine : calculatedFine;

                                    // Use avatar color from AportesTab logic if available, else default
                                    const avatarColor = row.member ? getAvatarColor(row.member.first_name || '', row.member.last_name || '') : 'bg-slate-100 text-slate-600';

                                    const isPaid = row.status === 'paid';
                                    const isPartial = row.status === 'partial';

                                    return (
                                        <tr key={row.chargeId} className="hover:bg-slate-50/80 transition-all cursor-default group">
                                            <td className="py-6 px-8">
                                                <div className="flex items-center gap-4">
                                                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-sm shadow-sm border-2 border-white shrink-0 ${avatarColor}`}>
                                                        {memberInitials}
                                                    </div>
                                                    <div>
                                                        <div className="font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
                                                            {row.member ? getFullName(row.member) : 'Desconocido'}
                                                        </div>
                                                        <div className="text-[11px] font-bold text-slate-400 mt-0.5 flex items-center gap-1.5">
                                                            <div className="w-1.5 h-1.5 rounded-full bg-slate-300"></div>
                                                            <span className="text-indigo-500">Cuota {cuotaNum}/{cuotaTotal}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Capital Column */}
                                            <td className="py-5 px-6 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className={`text-sm font-black ${isPaid ? 'text-slate-400' : 'text-slate-700'}`}>
                                                        ${capital.toFixed(2)}
                                                    </span>
                                                    {isPaid && (
                                                        <span className="text-[9px] font-black text-emerald-500 uppercase tracking-wider mt-0.5">Pagado</span>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Interest Column — Fine sits here */}
                                            <td className="py-5 px-6 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className={`text-sm font-black ${isPaid ? 'text-slate-400' : 'text-slate-700'}`}>
                                                        ${interest.toFixed(2)}
                                                    </span>
                                                    {isPaid ? (
                                                        <div className="flex flex-col items-center gap-1 mt-0.5">
                                                            <span className="text-[9px] font-black text-emerald-500 uppercase tracking-wider">Pagado</span>
                                                            {displayFine > 0 && (
                                                                <div className="bg-amber-50 text-amber-600 text-[8px] font-black px-1 py-0.5 rounded-md border border-amber-100 whitespace-nowrap">
                                                                    Multa: +${displayFine.toFixed(2)}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : displayFine > 0 ? (
                                                        <button
                                                            onClick={() => setFineExplanation({
                                                                show: true,
                                                                chargeType: 'Cuota de Préstamo (Multa sobre Interés)',
                                                                amount: interest,
                                                                fullAmount: row.amount,
                                                                dueDate: row.dueDate.toISOString(),
                                                                daysOverdue: daysOverdue,
                                                                fineType: groupConfig.loans?.fineType || 'none',
                                                                fineAmount: displayFine,
                                                                memberName: row.member ? getFullName(row.member) : 'Socio'
                                                            })}
                                                            className="text-[10px] font-bold text-rose-500 mt-0.5 whitespace-nowrap hover:underline cursor-pointer"
                                                        >
                                                            +${displayFine.toFixed(2)} multa
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </td>

                                            {/* Pendiente Column */}
                                            <td className="py-5 px-8 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className={`text-sm font-black ${isPaid ? 'text-emerald-600' : 'text-slate-900'}`}>
                                                        ${isPaid ? '0.00' : (row.remaining + displayFine).toFixed(2)}
                                                    </span>
                                                    {isPartial && (
                                                        <span className="text-[9px] font-black text-sky-600 uppercase tracking-wider mt-0.5">
                                                            ${row.paidBase.toFixed(2)} ya cubierto
                                                        </span>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Estado de Pago Column */}
                                            <td className="py-5 px-6 text-center">
                                                <button
                                                    onClick={() => handleRowTogglePay(row, capital, interest, displayFine)}
                                                    className="transition-transform active:scale-95"
                                                >
                                                    {isPaid ? (
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-emerald-50 text-emerald-600 border border-emerald-100">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                            AL DÍA
                                                        </span>
                                                    ) : isPartial ? (
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-sky-50 text-sky-600 border border-sky-100">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-sky-500"></span>
                                                            PARCIAL
                                                        </span>
                                                    ) : daysOverdue > 0 ? (
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-rose-50 text-rose-600 border border-rose-100">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                                            ATRASADO
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-amber-50 text-amber-600 border border-amber-100">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                                            PENDIENTE
                                                        </span>
                                                    )}
                                                </button>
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
            {showHistoryModal && (() => {
                const activeGroup = sortedLoans.filter(l => l.status === 'active' || l.status === 'approved');
                const finishedGroup = sortedLoans.filter(l => l.status !== 'active' && l.status !== 'approved');

                const renderLoanCard = (loan: any, isActive: boolean) => {
                    const member = members.find(m => m.id === loan.user_id);
                    const memberInitials = member ? getMemberInitials(member) : '??';
                    const avatarColor = member ? getAvatarColor(member.first_name || '', member.last_name || '') : 'bg-slate-100 text-slate-600';
                    const amount = Number(loan.amount);
                    const rate = Number(loan.interest_rate);
                    const term = loan.term_months;
                    const { capitalPerMonth, interestPerMonth, totalPerMonth: cuotaMensual } = computeLoanSplit(loan);
                    // Solo contar pagos ligados a este préstamo por su ID en notes -- solo
                    // loan_capital (no loan_interest) para no duplicar el conteo en
                    // préstamos nuevos con capital/interés como cargos separados.
                    const paidCount = fees.filter(f =>
                        (f.type === 'loan_payment' || f.type === 'loan_capital') &&
                        f.status === 'paid' &&
                        f.notes?.includes(loan.id)
                    ).length;
                    const progress = term > 0 ? Math.min((paidCount / term) * 100, 100) : 0;

                    return (
                        <div
                            key={loan.id}
                            className={`group rounded-2xl border transition-all hover:shadow-md ${isActive
                                ? 'bg-white border-emerald-200 border-l-4 border-l-emerald-500 shadow-sm'
                                : 'bg-slate-50/80 border-slate-200 opacity-75 hover:opacity-100'
                                }`}
                        >
                            <div className="p-5">
                                <div className="flex items-start gap-4">
                                    {/* Avatar */}
                                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center font-black text-sm shrink-0 shadow-sm border-2 border-white ${avatarColor}`}>
                                        {memberInitials}
                                    </div>

                                    {/* Main Info */}
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between mb-2">
                                            <div>
                                                <h4 className={`font-bold text-sm ${isActive ? 'text-slate-900' : 'text-slate-500'}`}>
                                                    {member ? `${member.first_name} ${member.last_name}` : 'Desconocido'}
                                                </h4>
                                                <div className="flex items-center gap-2 mt-0.5">
                                                    <Calendar className="w-3 h-3 text-slate-400" />
                                                    <span className="text-[11px] font-bold text-slate-400">
                                                        {new Date(loan.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                                                    </span>
                                                </div>
                                            </div>
                                            <StatusBadge status={loan.status} />
                                        </div>

                                        {/* Financial Details */}
                                        <div className="grid grid-cols-4 gap-3 mt-3">
                                            <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Monto</p>
                                                <p className={`text-sm font-black ${isActive ? 'text-slate-800' : 'text-slate-500'}`}>${amount.toFixed(2)}</p>
                                            </div>
                                            <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Tasa</p>
                                                <p className="text-sm font-black text-indigo-600">{rate}%</p>
                                            </div>
                                            <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Plazo</p>
                                                <p className={`text-sm font-black ${isActive ? 'text-slate-800' : 'text-slate-500'}`}>{term} meses</p>
                                            </div>
                                            <div className="bg-slate-50 rounded-lg px-3 py-2">
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Total</p>
                                                <p className={`text-sm font-black ${isActive ? 'text-slate-800' : 'text-slate-500'}`}>${(cuotaMensual * term).toFixed(2)}</p>
                                            </div>
                                        </div>

                                        {/* Progress Bar + Actions */}
                                        <div className="flex items-center gap-3 mt-3">
                                            <div className="flex-1">
                                                <div className="flex items-center justify-between mb-1">
                                                    <span className="text-[10px] font-bold text-slate-400">Progreso: {paidCount}/{term} cuotas</span>
                                                    <span className="text-[10px] font-black text-slate-500">{progress.toFixed(0)}%</span>
                                                </div>
                                                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full transition-all ${isActive ? 'bg-emerald-500' : 'bg-slate-400'}`}
                                                        style={{ width: `${progress}%` }}
                                                    />
                                                </div>
                                            </div>

                                            {/* Action Buttons */}
                                            <div className="flex items-center gap-1 shrink-0">
                                                {isActive && (
                                                    <button
                                                        onClick={() => { setShowHistoryModal(false); setRestructuringLoan(loan); }}
                                                        className="p-2 text-blue-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all"
                                                        title="Reestructurar"
                                                    >
                                                        <RefreshCw className="w-4 h-4" />
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => setLoanToDelete({ id: loan.id, memberName: member ? `${member.first_name} ${member.last_name}` : 'Desconocido', amount })}
                                                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
                                                    title="Eliminar"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                };

                return (
                    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowHistoryModal(false)}>
                        <div
                            className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col"
                            onClick={e => e.stopPropagation()}
                        >
                            {/* Header */}
                            <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-white">
                                <div>
                                    <h2 className="text-xl font-black text-slate-900 flex items-center gap-3">
                                        <div className="p-2 bg-slate-100 rounded-xl">
                                            <HistoryIcon className="w-5 h-5 text-slate-600" />
                                        </div>
                                        Historial de Préstamos
                                    </h2>
                                    <p className="text-xs font-bold text-slate-400 mt-1 ml-12">{sortedLoans.length} préstamo{sortedLoans.length !== 1 ? 's' : ''} registrado{sortedLoans.length !== 1 ? 's' : ''}</p>
                                </div>
                                <button onClick={() => setShowHistoryModal(false)} className="p-2 hover:bg-slate-100 rounded-xl transition-colors">
                                    <XCircle className="w-6 h-6 text-slate-400" />
                                </button>
                            </div>

                            {/* Content */}
                            <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50/50">
                                {sortedLoans.length === 0 ? (
                                    <div className="text-center py-16">
                                        <Banknote className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                                        <p className="text-slate-400 font-bold">No hay préstamos registrados</p>
                                    </div>
                                ) : (
                                    <>
                                        {/* Active Loans Section */}
                                        {activeGroup.length > 0 && (
                                            <div>
                                                <div className="flex items-center gap-2 mb-3">
                                                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                                    <span className="text-[11px] font-black text-emerald-700 uppercase tracking-widest">Préstamos Activos</span>
                                                    <span className="text-[10px] font-bold text-emerald-500 bg-emerald-50 px-2 py-0.5 rounded-full">{activeGroup.length}</span>
                                                </div>
                                                <div className="space-y-3">
                                                    {activeGroup.map(loan => renderLoanCard(loan, true))}
                                                </div>
                                            </div>
                                        )}

                                        {/* Separator */}
                                        {activeGroup.length > 0 && finishedGroup.length > 0 && (
                                            <div className="flex items-center gap-3">
                                                <div className="flex-1 h-px bg-slate-200" />
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Finalizados</span>
                                                <div className="flex-1 h-px bg-slate-200" />
                                            </div>
                                        )}

                                        {/* Finished Loans Section */}
                                        {finishedGroup.length > 0 && (
                                            <div>
                                                {activeGroup.length === 0 && (
                                                    <div className="flex items-center gap-2 mb-3">
                                                        <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                                                        <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Préstamos Finalizados</span>
                                                        <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{finishedGroup.length}</span>
                                                    </div>
                                                )}
                                                <div className="space-y-2">
                                                    {finishedGroup.map(loan => renderLoanCard(loan, false))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Request Modal */}
            {showRequestModal && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4 transition-all" onClick={() => setShowRequestModal(false)}>
                    <div
                        className={`bg-white rounded-3xl shadow-2xl w-full h-[650px] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-300 transition-all m-auto ${requestData.userId ? 'max-w-5xl' : 'max-w-lg'
                            }`}
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Header System Style */}
                        <div className="bg-white px-8 py-5 border-b border-slate-100 flex justify-between items-center shrink-0">
                            <div className="flex items-center gap-4">
                                {requestData.userId && (
                                    <button
                                        onClick={() => setRequestData({ ...requestData, userId: '' })}
                                        className="p-2 hover:bg-slate-50 rounded-xl transition-all text-slate-400 hover:text-slate-600 border border-transparent hover:border-slate-200"
                                    >
                                        <ArrowLeft className="w-5 h-5" />
                                    </button>
                                )}
                                <div>
                                    <h3 className="text-xl font-black text-slate-800 tracking-tight flex items-center gap-3">
                                        <div className="p-2 bg-emerald-50 rounded-lg">
                                            <Banknote className="w-6 h-6 text-emerald-600" />
                                        </div>
                                        {requestData.userId ? 'Detalles de Solicitud' : 'Nuevo Préstamo'}
                                    </h3>
                                    <p className="text-sm text-slate-500 font-medium mt-1 ml-1">
                                        {requestData.userId
                                            ? `Configurando préstamo para ${getMemberShortName(members.find(m => m.id === requestData.userId))}`
                                            : 'Selecciona un socio para comenzar'}
                                    </p>
                                </div>
                            </div>
                            <button onClick={() => setShowRequestModal(false)} className="p-2 hover:bg-slate-50 rounded-full transition-all text-slate-400 hover:text-slate-600">
                                <XCircle className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto bg-slate-50/50">
                            {!requestData.userId ? (
                                /* STEP 1: MEMBER SELECTION - CLEAN LAYOUT */
                                <div className="max-w-lg mx-auto w-full h-full flex flex-col transition-all">
                                    <div className="p-6 sticky top-0 backdrop-blur z-10 transition-all">
                                        <div className="relative group w-full transition-all">
                                            <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
                                            <input
                                                type="text"
                                                placeholder="Buscar socio..."
                                                value={memberSearch}
                                                onChange={(e) => setMemberSearch(e.target.value)}
                                                autoFocus
                                                className="w-full pl-14 pr-4 py-4 bg-white border-2 border-slate-200 focus:border-emerald-500 rounded-2xl text-lg font-bold text-slate-800 focus:outline-none transition-all placeholder:text-slate-400 shadow-sm focus:ring-4 focus:ring-emerald-500/10"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex-1 overflow-y-auto px-2 pb-6 space-y-1 transition-all">
                                        {filteredMembersForDropdown.map(member => (
                                            <button
                                                key={member.id}
                                                onClick={() => setRequestData({ ...requestData, userId: member.id })}
                                                className="w-full px-4 py-3 flex items-center gap-4 hover:bg-slate-50 rounded-xl transition-all text-left group border border-transparent hover:border-slate-200"
                                            >
                                                <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-sm font-black text-slate-500 group-hover:bg-white group-hover:text-emerald-600 group-hover:shadow-sm transition-all border border-slate-200/50">
                                                    {getMemberInitials(member)}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-base font-bold text-slate-700 group-hover:text-slate-900 transition-colors capitalize">
                                                        {`${member.last_name || ''} ${member.second_last_name || ''} ${member.first_name || ''} ${member.middle_name || ''}`.replace(/\s+/g, ' ').trim().toLowerCase()}
                                                    </p>
                                                </div>
                                                <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-300 group-hover:text-emerald-500 group-hover:bg-emerald-50 transition-all opacity-0 group-hover:opacity-100 translate-x-2 group-hover:translate-x-0">
                                                    <ChevronRight className="w-5 h-5" />
                                                </div>
                                            </button>
                                        ))}
                                    </div>

                                    {filteredMembersForDropdown.length === 0 && (
                                        <div className="py-20 text-center">
                                            <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-6">
                                                <Search className="w-10 h-10 text-slate-300" />
                                            </div>
                                            <p className="text-slate-600 font-bold text-xl mb-2">No se encontraron socios</p>
                                            <p className="text-slate-400">Intenta buscar con otro nombre o apellido</p>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                /* STEP 2: LOAN FORM - SYSTEM 2-COL LAYOUT */
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full p-6">
                                    {/* LEFT COLUMN: Controls */}
                                    <div className="lg:col-span-5 space-y-6">

                                        {/* Liquidity Widget */}
                                        <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200">
                                            <div className="flex justify-between items-center mb-3">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Liquidez Disponible</span>
                                                <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100">Fondos</span>
                                            </div>
                                            <div className="flex items-baseline gap-1">
                                                <span className="text-2xl font-black text-emerald-700 tracking-tight">${liquidity.availableLiquidity.toFixed(2)}</span>
                                                <span className="text-xs font-bold text-slate-400">USD</span>
                                            </div>
                                            <div className="mt-3 w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                                <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${Math.min(100, (Number(requestData.amount) / liquidity.availableLiquidity) * 100)}%` }}></div>
                                            </div>
                                        </div>

                                        {/* Inputs Card */}
                                        <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200 space-y-6">
                                            {/* Amount */}
                                            <div>
                                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">Monto Solicitado</label>
                                                <div className="relative group">
                                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-black text-xl group-focus-within:text-emerald-500 transition-colors">$</div>
                                                    <input
                                                        type="number"
                                                        required
                                                        placeholder="0.00"
                                                        step="0.01"
                                                        value={requestData.amount}
                                                        onChange={(e) => setRequestData({ ...requestData, amount: e.target.value })}
                                                        autoFocus
                                                        className="w-full pl-10 pr-4 py-3 bg-slate-50 hover:bg-white border focus:bg-white border-slate-200 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 rounded-xl text-3xl font-black text-slate-800 focus:outline-none transition-all placeholder:text-slate-300 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                </div>
                                            </div>

                                            {/* Term */}
                                            <div>
                                                <div className="flex justify-between items-center mb-2">
                                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Plazo (Meses)</label>
                                                    <span className="text-[10px] font-bold text-indigo-500 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                                                        {(Number(groupConfig.loans?.interestRate || 0)).toFixed(1)}% Mensual
                                                    </span>
                                                </div>

                                                <div className="grid grid-cols-4 gap-2 mb-3">
                                                    {[1, 2, 3, 6].map(months => (
                                                        <button
                                                            key={months}
                                                            type="button"
                                                            onClick={() => setRequestData({ ...requestData, termMonths: months.toString() })}
                                                            className={`py-2 rounded-lg border font-black text-sm transition-all ${Number(requestData.termMonths) === months
                                                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-md shadow-indigo-200'
                                                                : 'bg-white border-slate-200 text-slate-500 hover:border-indigo-300 hover:text-indigo-600'
                                                                }`}
                                                        >
                                                            {months}m
                                                        </button>
                                                    ))}
                                                </div>
                                                <div className="relative">
                                                    <input
                                                        type="number"
                                                        placeholder="Otro..."
                                                        min="1"
                                                        value={requestData.termMonths}
                                                        onChange={(e) => setRequestData({ ...requestData, termMonths: e.target.value })}
                                                        className={`w-full px-4 py-3 bg-slate-50 border focus:bg-white border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 rounded-xl font-bold text-slate-800 focus:outline-none transition-all text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${![1, 2, 3, 6].includes(Number(requestData.termMonths)) && Number(requestData.termMonths) > 0 ? 'border-indigo-500 bg-white' : ''
                                                            }`}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* RIGHT COLUMN: Summary Table */}
                                    <div className="lg:col-span-7 h-full flex flex-col">
                                        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col h-full min-h-[400px]">
                                            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-white sticky top-0 z-10">
                                                <div className="flex items-center gap-3">
                                                    <div className="p-1.5 bg-slate-100 rounded-md">
                                                        <TrendingUp className="w-4 h-4 text-slate-500" />
                                                    </div>
                                                    <div>
                                                        <h4 className="font-black text-slate-800 text-sm">Simulación del Plan</h4>
                                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Desglose de Pagos</p>
                                                    </div>
                                                </div>
                                                {Number(requestData.amount) > 0 && Number(requestData.termMonths) > 0 && (
                                                    <div className="text-right">
                                                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cuota Mensual</p>
                                                        <p className="text-lg font-black text-emerald-600">
                                                            ${((Number(requestData.amount) / Number(requestData.termMonths)) + (Number(requestData.amount) * (Number(groupConfig.loans?.interestRate || 0) / 100))).toFixed(2)}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>

                                            {Number(requestData.amount) > 0 && Number(requestData.termMonths) > 0 ? (
                                                <div className="flex-1 overflow-y-auto p-0 scrollbar-thin scrollbar-thumb-slate-200 scrollbar-track-transparent">
                                                    <table className="w-full text-left border-collapse">
                                                        <thead className="sticky top-0 bg-slate-50 shadow-sm z-[5]">
                                                            <tr className="text-[9px] font-black text-slate-400 uppercase tracking-widest border-y border-slate-100">
                                                                <th className="px-6 py-3">#</th>
                                                                <th className="px-6 py-3 text-right">Capital</th>
                                                                <th className="px-6 py-3 text-right">Interés</th>
                                                                <th className="px-6 py-3 text-right">Total</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-50 text-xs">
                                                            {Array.from({ length: Number(requestData.termMonths) }).map((_, i) => (
                                                                <tr key={i} className="hover:bg-slate-50 transition-colors">
                                                                    <td className="px-6 py-3 font-bold text-slate-500">{i + 1}</td>
                                                                    <td className="px-6 py-3 font-medium text-slate-500 text-right">
                                                                        ${(Number(requestData.amount) / Number(requestData.termMonths)).toFixed(2)}
                                                                    </td>
                                                                    <td className="px-6 py-3 font-medium text-slate-500 text-right">
                                                                        ${(Number(requestData.amount) * (Number(groupConfig.loans?.interestRate || 0) / 100)).toFixed(2)}
                                                                    </td>
                                                                    <td className="px-6 py-3 font-black text-slate-900 text-right">
                                                                        ${((Number(requestData.amount) / Number(requestData.termMonths)) + (Number(requestData.amount) * (Number(groupConfig.loans?.interestRate || 0) / 100))).toFixed(2)}
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                            <tr className="bg-slate-50 font-black text-slate-800 border-t-2 border-slate-100">
                                                                <td className="px-6 py-4">TOTAL</td>
                                                                <td className="px-6 py-4 text-right">${Number(requestData.amount).toFixed(2)}</td>
                                                                <td className="px-6 py-4 text-right text-emerald-600">
                                                                    +${(Number(requestData.amount) * (Number(groupConfig.loans?.interestRate || 0) / 100) * Number(requestData.termMonths)).toFixed(2)}
                                                                </td>
                                                                <td className="px-6 py-4 text-right text-lg">
                                                                    ${(
                                                                        (Number(requestData.amount) + (Number(requestData.amount) * (Number(groupConfig.loans?.interestRate || 0) / 100) * Number(requestData.termMonths)))
                                                                    ).toFixed(2)}
                                                                </td>
                                                            </tr>
                                                        </tbody>
                                                    </table>
                                                </div>
                                            ) : (
                                                <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8">
                                                    <TrendingUp className="w-12 h-12 mb-4 text-slate-200" />
                                                    <p className="font-bold text-sm">Ingresa un monto y plazo para ver la proyección</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Footer System Style */}
                        <div className="px-8 py-5 border-t border-slate-100 bg-white flex justify-between items-center shrink-0 z-20">
                            <div className="flex items-center gap-3 text-slate-400">
                                <Info className="w-4 h-4" />
                                <p className="text-[10px] font-bold uppercase tracking-wider max-w-lg hidden sm:block">
                                    * Revisa los detalles antes de confirmar
                                </p>
                            </div>
                            <div className="flex gap-4">
                                <button
                                    type="button"
                                    onClick={() => setShowRequestModal(false)}
                                    className="px-6 py-3 text-xs font-black text-slate-500 hover:text-slate-800 hover:bg-slate-50 rounded-xl transition-all tracking-wide border border-transparent hover:border-slate-200"
                                >
                                    CANCELAR
                                </button>
                                {requestData.userId && (
                                    <button
                                        onClick={onSubmitRequest}
                                        disabled={Number(requestData.amount) <= 0 || Number(requestData.termMonths) <= 0 || Number(requestData.amount) > liquidity.availableLiquidity}
                                        className="px-8 py-3 bg-slate-900 hover:bg-black text-white text-xs font-black rounded-xl shadow-lg shadow-slate-900/20 hover:shadow-xl hover:shadow-slate-900/30 transition-all flex items-center gap-2.5 disabled:opacity-50 disabled:shadow-none disabled:cursor-not-allowed"
                                    >
                                        Crear Préstamo
                                        <ArrowRight className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <ConfirmationModal
                isOpen={showLiquidityConfirm}
                onClose={() => setShowLiquidityConfirm(false)}
                onConfirm={confirmLiquidityLoan}
                title="Supera Liquidez Disponible"
                message={`El monto solicitado ($${pendingLoanData?.amount.toFixed(2)}) supera la liquidez actualmente disponible ($${liquidity.availableLiquidity.toFixed(2)}). ¿Deseas continuar con la generación de este préstamo?`}
                type="info"
                confirmText="Sí, Continuar"
            />

            {restructuringLoan && (
                <LoanRestructureModal
                    isOpen={!!restructuringLoan}
                    onClose={() => setRestructuringLoan(null)}
                    loan={restructuringLoan}
                    paidCharges={fees.filter(f =>
                        (f.type === 'loan_payment' || f.type === 'loan_capital') &&
                        f.status === 'paid' &&
                        (f.loan_id === restructuringLoan.id || f.notes?.includes(restructuringLoan.id))
                    )}
                    onSuccess={() => {
                        handleRestructureSuccess();
                        setRestructuringLoan(null);
                    }}
                />
            )}

            <ConfirmationModal
                isOpen={!!loanToDelete}
                onClose={() => setLoanToDelete(null)}
                onConfirm={handleDeleteLoan}
                title="¿Eliminar Préstamo?"
                message={`¿Estás seguro de que deseas eliminar el préstamo de ${loanToDelete?.memberName || 'este socio'} por $${Number(loanToDelete?.amount || '0').toFixed(2)}? Esta acción no se puede deshacer.`}
                type="danger"
                confirmText="Eliminar"
            />
        </div>
    );
}

function StatusBadge({ status }: { status: string }) {
    const configs: Record<string, { label: string, color: string, icon: any }> = {
        pending: { label: 'Pendiente', color: 'bg-amber-50 text-amber-700 border-amber-100', icon: Clock },
        approved: { label: 'Aprobado', color: 'bg-indigo-50 text-indigo-700 border-indigo-100', icon: CheckCircle2 },
        active: { label: 'Activo', color: 'bg-emerald-50 text-emerald-700 border-emerald-100', icon: TrendingUp },
        paid: { label: 'Pagado', color: 'bg-emerald-50 text-emerald-700 border-emerald-100', icon: CheckCircle2 },
        rejected: { label: 'Rechazado', color: 'bg-rose-50 text-rose-700 border-rose-100', icon: XCircle },
    };

    const config = configs[status] || configs.pending;
    const Icon = config.icon;

    return (
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${config.color}`}>
            <Icon className="w-3.5 h-3.5" />
            {config.label}
        </span>
    );
}


