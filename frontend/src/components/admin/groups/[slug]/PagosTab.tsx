import MobileDisclosure from '@/components/ui/MobileDisclosure';
import React, { useState, useMemo, useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fee, Member } from '@/app/admin/groups/[slug]/types';
import { computeLoanSplit } from '@/utils/financialUtils';
import { formatMemberName } from '@/lib/memberName';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';
import FineExplanationModal from './FineExplanationModal';
import VoucherHistoryModal from './VoucherHistoryModal';
import EventsModal from './EventsModal';
import DismissReceiptModal from './DismissReceiptModal';
import MemberPaymentPanel from './MemberPaymentPanel';
import AportesAnnualModal from './AportesAnnualModal';
import GestionAnnualModal from './GestionAnnualModal';
import PrestamosAnnualModal from './PrestamosAnnualModal';
import ActividadAnnualModal from './ActividadAnnualModal';
import CycleChargesPanel from './CycleChargesPanel';
import { CreditCard, Search, ArrowLeft, Calendar, FileText, TrendingUp, Wallet, DollarSign, Landmark, Gift, Briefcase, Percent, AlertTriangle, CheckCircle2, MessageCircle, X, Activity, RefreshCw, PartyPopper, ChevronRight, CalendarPlus } from 'lucide-react';
import { roundMoney } from '@/utils/money';
import { toast } from 'sonner';
import type { AdminLoanRequest } from '@/lib/loanRequests';
import { extraAccountOwner, extraAccountShortName, nestUnderOwner, shortNameInitials } from '@/lib/extraAccountOrder';
import { useAdminAccess } from '@/context/AdminAccessContext';

interface PendingReceiptSummary {
    userId: string;
    intakeId: string;
    confidenceScore: number | null;
    parsedAmount: number | null;
    receiptType: string | null;
}

interface PagosTabProps {
    fees: Fee[];
    members: Member[];
    groupConfig: any;
    currentTime: Date;
    groupId?: string;
    cycleYear?: number;
    /** Grupo con bolsas de capital (pestaña «Camino al 65 %» en Préstamos). */
    capitalBooks?: boolean;
    slug?: string;
    groupName?: string;
    fetchFees?: () => void;
    loans?: any[];
    liquidity?: { totalPaid: number; totalApproved: number; availableLiquidity: number };
    selectedMonthDate: Date;
    navigateMonth: (direction: 'prev' | 'next') => void;
    getAvatarColor: (first: string, last: string) => string;
    setFineExplanation: (exp: any) => void;
    // Roster crudo (group.members) para el modal de generar cuotas -- mismo shape que usa AportesTab.
    rosterMembers?: any[];
    onOpenSuspensionDetails?: (memberId: string) => void;
    // Después de «Crear valores del año»: recarga cargos y socios.
    onChargesCreated?: () => void;
    // Handlers/estado migrados desde AportesTab/LoansTab para los modales anuales.
    handleDeleteMonthlyCharges?: (months: string[], types: string[]) => Promise<void>;
    setShowUnifiedConfig?: (show: boolean) => void;
    newDueDate?: string;
    setNewDueDate?: (d: string) => void;
    selectedDueDateTypes?: string[];
    setSelectedDueDateTypes?: (t: string[]) => void;
    updatingDueDate?: boolean;
    handleUpdateDueDate?: () => void;
    showEditDueDateModal?: boolean;
    setShowEditDueDateModal?: (s: boolean) => void;
    handleLoanRequest?: (data: any) => Promise<boolean | void>;
    handleRestructureSuccess?: () => void;
    loanToDelete?: any;
    setLoanToDelete?: (loan: any) => void;
    handleDeleteLoan?: () => Promise<void>;
    loanRequests?: AdminLoanRequest[];
    handleApproveLoanRequest?: (request: AdminLoanRequest, form: { amount: number; termMonths: number; note: string }) => Promise<boolean>;
    handleRejectLoanRequest?: (request: AdminLoanRequest, reason: string) => Promise<boolean>;
}

export default function PagosTab({
    fees,
    members,
    groupConfig,
    currentTime,
    groupId,
    cycleYear,
    capitalBooks,
    slug,
    groupName,
    fetchFees,
    loans = [],
    liquidity,
    selectedMonthDate,
    navigateMonth,
    getAvatarColor,
    setFineExplanation,
    rosterMembers,
    onOpenSuspensionDetails,
    onChargesCreated,
    handleDeleteMonthlyCharges,
    setShowUnifiedConfig,
    newDueDate,
    setNewDueDate,
    selectedDueDateTypes,
    setSelectedDueDateTypes,
    updatingDueDate,
    handleUpdateDueDate,
    showEditDueDateModal,
    setShowEditDueDateModal,
    handleLoanRequest,
    handleRestructureSuccess,
    loanToDelete,
    setLoanToDelete,
    handleDeleteLoan,
    loanRequests = [],
    handleApproveLoanRequest,
    handleRejectLoanRequest,
}: PagosTabProps) {
    const [searchQuery, setSearchQuery] = useState('');
    // Selector de concepto de la "Caja": filtra la tabla de pendientes por área
    // (aportes / préstamos / actividad extra) sin salir de la vista unificada.
    const [conceptFilter, setConceptFilter] = useState<'all' | 'aportes' | 'prestamos' | 'actividad'>('all');
    // Modales anuales por concepto (reemplazan la navegación a las páginas completas).
    const [showAportesModal, setShowAportesModal] = useState(false);
    // «Crear valores del año»: cuota, gestión y agasajo en un solo panel.
    const [showCycleCharges, setShowCycleCharges] = useState(false);
    // Crear o borrar los valores del año es del administrador de SOMA (docs/admin-de-grupo.md).
    const { manageYearValues } = useAdminAccess();
    const canCreateValues = manageYearValues && !!slug && !!cycleYear && !!rosterMembers && !!onChargesCreated
        && !!(groupConfig?.fees?.enabled || groupConfig?.adminFee?.enabled || groupConfig?.agasajo?.enabled);
    const [showGestionModal, setShowGestionModal] = useState(false);
    const [showPrestamosModal, setShowPrestamosModal] = useState(false);
    const [prestamosView, setPrestamosView] = useState<'summary' | 'requests'>('summary');
    const pendingLoanRequests = loanRequests.filter((r) => r.status === 'pending').length;
    const [showActividadModal, setShowActividadModal] = useState(false);
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [showEventsModal, setShowEventsModal] = useState(false);
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
    // La Caja nativa de la app (docs/app-nativa.md → «Caja nativa») abre aquí el pago de un socio
    // con `?tab=pagos&pay=<id>`; al cerrar el panel se quita `pay` y la app vuelve a su Caja.
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const navigation = useRouter();
    const payFor = searchParams.get('pay');
    const [lastPayFor, setLastPayFor] = useState(payFor);
    if (lastPayFor !== payFor) {
        // Atrás en la app quita `pay` sin pasar por el botón cerrar: el panel también se cierra.
        setLastPayFor(payFor);
        if (lastPayFor && !payFor) setSelectedMemberId(null);
    }
    useEffect(() => {
        if (payFor && members.some((m) => m.id === payFor)) setSelectedMemberId(payFor);
    }, [payFor, members]);
    const closePaymentPanel = () => {
        setSelectedMemberId(null);
        if (payFor) navigation.replace(`${pathname}?tab=pagos`);
    };
    const [pendingReceipts, setPendingReceipts] = useState<PendingReceiptSummary[]>([]);
    const [voucherRefreshTrigger, setVoucherRefreshTrigger] = useState(0);
    // Local fine explanation for this tab's own modal
    const [localFineExplanation, setLocalFineExplanation] = useState<any>(null);
    // Monthly collection summary from voucher data
    const [monthlySummary, setMonthlySummary] = useState({ cuotas: 0, gestion: 0, agasajo: 0, capital: 0, interes: 0, actividad: 0, multas: 0 });
    const [collectionsRefresh, setCollectionsRefresh] = useState(0);

    // Descarte auditable de un comprobante detectado por error (duplicado, ilegible, de
    // otro grupo) -- nunca se borra el registro, solo deja de aparecer como pendiente.
    const [dismissTargetIntakeId, setDismissTargetIntakeId] = useState<string | null>(null);
    const [dismissing, setDismissing] = useState(false);
    const handleDismissReceipt = async (reason: string) => {
        if (!dismissTargetIntakeId) return;
        setDismissing(true);
        try {
            const res = await fetch(`/api/admin/receipt-review/${dismissTargetIntakeId}/dismiss`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason }),
            });
            if (res.ok) {
                setVoucherRefreshTrigger(prev => prev + 1);
                setDismissTargetIntakeId(null);
            }
        } catch (err) {
            console.error('Failed to dismiss receipt:', err);
        } finally {
            setDismissing(false);
        }
    };

    // Reintenta la autonomía real sobre un comprobante que quedó sin resolver -- para
    // cuando el motivo fue un bug del parser/OCR ya corregido (ej. no reconoció el N°
    // de comprobante que sí estaba impreso): re-parsea el mismo texto guardado, sin
    // que el socio tenga que volver a mandar la imagen.
    const [reprocessingIntakeId, setReprocessingIntakeId] = useState<string | null>(null);
    const handleReprocessReceipt = async (intakeId: string) => {
        setReprocessingIntakeId(intakeId);
        try {
            const res = await fetch(`/api/admin/receipt-review/${intakeId}/reprocess`, { method: 'POST' });
            const body = await res.json();
            if (!res.ok) {
                // ej. 404 si alguien más ya lo resolvió o descartó mientras tanto.
                toast.error(body.message || 'No se pudo reprocesar el comprobante; puede que ya se haya resuelto.');
                setVoucherRefreshTrigger(prev => prev + 1);
                return;
            }
            if (body.applied) {
                toast.success('Comprobante aplicado correctamente.');
                if (fetchFees) fetchFees();
                setVoucherRefreshTrigger(prev => prev + 1);
                setCollectionsRefresh(prev => prev + 1);
            } else {
                toast.warning(`No se pudo aplicar automáticamente (motivo: ${body.reason}). Sigue disponible para registrar manualmente.`);
            }
        } catch (err) {
            console.error('Failed to reprocess receipt:', err);
            toast.error('Error al reprocesar el comprobante.');
        } finally {
            setReprocessingIntakeId(null);
        }
    };

    // keepOpen=true cuando al miembro le queda otro comprobante de WhatsApp sin
    // resolver -- en ese caso el panel se mantiene abierto para procesarlo enseguida.
    const handlePaymentComplete = (keepOpen?: boolean) => {
        if (fetchFees) fetchFees();
        setVoucherRefreshTrigger(prev => prev + 1);
        setCollectionsRefresh(prev => prev + 1);
        if (!keepOpen) closePaymentPanel();
    };

    // Comprobantes de WhatsApp detectados y sin resolver, para el badge "Comprobante
    // detectado" por miembro -- mismo endpoint que usaba RevisarPagosModal.
    useEffect(() => {
        if (!groupId) return;
        let cancelled = false;
        fetch(`/api/admin/receipt-review/pending-for-group/${groupId}`, { cache: 'no-store' })
            .then(res => (res.ok ? res.json() : []))
            .then(data => { if (!cancelled) setPendingReceipts(Array.isArray(data) ? data : []); })
            .catch(() => { if (!cancelled) setPendingReceipts([]); });
        return () => { cancelled = true; };
    }, [groupId, voucherRefreshTrigger]);

    // Helpers
    const getMemberFullName = (member: Member | undefined) => {
        if (!member) return 'Desconocido';
        return formatMemberName(member);
    };

    const getTypeLabel = (type: string) => {
        switch (type) {
            case 'Cuota': case 'fee': return 'Aporte';
            case 'Agasajo': case 'agasajo': return 'Agasajo';
            case 'adminFee': case 'admin_fee': case 'Gestión': return 'Gestión';
            case 'loan_payment': return 'Préstamo';
            case 'loan_capital': return 'Capital Préstamo';
            case 'loan_interest': return 'Interés Préstamo';
            case 'extra_activity': return 'Actividad';
            case 'extra_savings': return 'Ahorro extra';
            case 'fine': return 'Multa';
            default: return type;
        }
    };



    // Build unified pending rows from sortedMembers charges (already precomputed by useGroupPageLogic)
    const pendingRows = useMemo(() => {
        const selectedMonthString = `${selectedMonthDate.getFullYear()}-${String(selectedMonthDate.getMonth() + 1).padStart(2, '0')}`;
        const seenChargeIds = new Set<string>();

        const rows: {
            memberId: string;
            memberName: string;
            firstName: string;
            lastName: string;
            type: string;
            typeLabel: string;
            pending: number;
            fine: number;
            totalPending: number;
            status: string;
            dueDate: string;
            daysOverdue: number;
            isCarry: boolean;
            chargeId: string;
            fineBaseAmount: number;
        }[] = [];

        const loansMap = new Map(loans.map((l: any) => [l.id, l]));
        const userActiveLoanMap = new Map();
        loans.forEach((l: any) => {
            if (l.status === 'active' || l.status === 'approved') {
                userActiveLoanMap.set(l.user_id, l);
            }
        });

        // Collect ALL charges from members (sortedMembers already includes fee, agasajo, adminFee, and loan_payment)
        members.forEach((m: any) => {
            const charges = m.charges || {};
            Object.values(charges).forEach((charge: any) => {
                if (charge.status === 'paid') return;

                // Deduplicate by charge ID
                if (seenChargeIds.has(charge.id)) return;
                seenChargeIds.add(charge.id);

                const amount = Number(charge.amount);
                // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
                // finalizeSource en charges.service.ts) -- restar fine_amount evita ocultar
                // de esta vista un cargo que en realidad sigue debiendo su base.
                const paidAmount = Number(charge.paid_amount || 0) - Number(charge.fine_amount || 0);
                const pending = Math.max(0, amount - paidAmount);
                const fine = Number(charge.fine || 0);

                if (pending + fine <= 0) return;

                // Las multas de préstamo se calculan solo sobre el interés, no sobre capital+interés
                // (misma regla que LoansTab). Para el resto de tipos, la base sigue siendo el pendiente.
                let fineBaseAmount = pending;
                if (charge.type === 'loan_payment') {
                    const loanId = charge.loan_id || charge.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
                    const loan = loanId ? loansMap.get(loanId) : userActiveLoanMap.get(m.user_id || m.id);
                    if (loan && Number(loan.amount) > 0) {
                        fineBaseAmount = computeLoanSplit(loan).interestPerMonth;
                    }
                }

                const isAgasajoCarry = (charge.type === 'agasajo' || charge.type === 'Agasajo') && charge.period && charge.period < selectedMonthString;

                rows.push({
                    memberId: m.user_id || m.id,
                    memberName: getMemberFullName(m),
                    firstName: m.first_name || '',
                    lastName: m.last_name || '',
                    type: charge.type,
                    typeLabel: getTypeLabel(charge.type),
                    pending,
                    fine,
                    totalPending: pending + fine,
                    status: charge.status,
                    dueDate: charge.due_date || '',
                    daysOverdue: charge.daysOverdue || 0,
                    isCarry: isAgasajoCarry,
                    chargeId: charge.id,
                    fineBaseAmount,
                });
            });
        });

        // Filter by search + concepto seleccionado
        const lowerQuery = searchQuery.toLowerCase();
        const typeConcept = (type: string): 'aportes' | 'prestamos' | 'actividad' => {
            if (type === 'loan_payment' || type === 'loan_capital' || type === 'loan_interest') return 'prestamos';
            if (type === 'extra_activity') return 'actividad';
            return 'aportes'; // fee, agasajo, adminFee, fine
        };
        const filtered = rows.filter(r => {
            if (conceptFilter !== 'all' && typeConcept(r.type) !== conceptFilter) return false;
            if (searchQuery && !r.memberName.toLowerCase().includes(lowerQuery)) return false;
            return true;
        });

        // Sort: group by member name, then by type order
        const typeOrder: Record<string, number> = {
            'fee': 0, 'Cuota': 0,
            'agasajo': 1, 'Agasajo': 1,
            'adminFee': 2, 'admin_fee': 2, 'Gestión': 2,
            'loan_payment': 3, 'loan_capital': 3, 'loan_interest': 3,
            'extra_activity': 4,
        };

        filtered.sort((a, b) => {
            const nameCompare = a.memberName.localeCompare(b.memberName);
            if (nameCompare !== 0) return nameCompare;
            return (typeOrder[a.type] ?? 99) - (typeOrder[b.type] ?? 99);
        });

        return filtered;
    }, [members, searchQuery, conceptFilter, selectedMonthDate, loans]);

    // Roster completo: a diferencia de antes (solo miembros con algo pendiente), ahora
    // se agrupa TODO el roster -- un miembro sin cargos pendientes aparece con `rows: []`
    // y se renderiza como una única fila "Pagado", en vez de desaparecer de la tabla.
    const groupedByMember = useMemo(() => {
        const groups: { memberId: string; memberName: string; firstName: string; lastName: string; rows: typeof pendingRows; pendingReceipt: PendingReceiptSummary | null }[] = [];
        const groupByMemberId = new Map<string, typeof groups[0]>();

        pendingRows.forEach(row => {
            let group = groupByMemberId.get(row.memberId);
            if (!group) {
                group = {
                    memberId: row.memberId,
                    memberName: row.memberName,
                    firstName: row.firstName,
                    lastName: row.lastName,
                    rows: [],
                    pendingReceipt: pendingReceipts.find(p => p.userId === row.memberId) || null,
                };
                groupByMemberId.set(row.memberId, group);
                groups.push(group);
            }
            group.rows.push(row);
        });

        const lowerQuery = searchQuery.toLowerCase();
        members.forEach((m: any) => {
            const memberId = m.user_id || m.id;
            if (groupByMemberId.has(memberId)) return; // ya tiene cargos pendientes, ya está en la lista

            const memberName = getMemberFullName(m);
            if (searchQuery && !memberName.toLowerCase().includes(lowerQuery)) return;

            groups.push({
                memberId,
                memberName,
                firstName: m.first_name || '',
                lastName: m.last_name || '',
                rows: [],
                pendingReceipt: pendingReceipts.find(p => p.userId === memberId) || null,
            });
        });

        groups.sort((a, b) => a.memberName.localeCompare(b.memberName));
        // Cada cuenta adicional justo debajo de su dueño (docs/cuenta-adicional.md).
        const ownerById = new Map(members.map((m) => [m.user_id || m.id, extraAccountOwner(m)]));
        return nestUnderOwner(groups, (g) => g.memberId, (g) => ownerById.get(g.memberId));
    }, [pendingRows, members, searchQuery, pendingReceipts]);
    // Cuenta adicional cuyo dueño está en la lista: se dibuja sangrada y unida a él.
    const nestedIds = useMemo(() => {
        const listed = new Set(groupedByMember.map((g) => g.memberId));
        return new Set(members
            .filter((m) => { const owner = extraAccountOwner(m); return !!owner && listed.has(owner); })
            .map((m) => m.user_id || m.id));
    }, [groupedByMember, members]);
    // Debajo de su dueño, la cuenta adicional muestra solo su nombre («Mateo Ruiz»).
    const shortNames = useMemo(() => new Map(members
        .filter((m) => nestedIds.has(m.user_id || m.id))
        .map((m) => [m.user_id || m.id, extraAccountShortName(m.first_name)] as const)), [members, nestedIds]);
    const shownName = (g: { memberId: string; memberName: string }) => shortNames.get(g.memberId) ?? g.memberName;
    const shownInitials = (g: { memberId: string; firstName: string; lastName: string }) => {
        const short = shortNames.get(g.memberId);
        return short ? shortNameInitials(short) : `${g.firstName[0] ?? ''}${g.lastName[0] ?? ''}`;
    };
    const suspendedIds = new Set((rosterMembers || []).filter(member => member.status === 'suspended').map(member => member.user_id || member.id));

    // Fetch monthly collections from voucher data (real payment dates)
    const selectedMonthString = `${selectedMonthDate.getFullYear()}-${String(selectedMonthDate.getMonth() + 1).padStart(2, '0')}`;

    useEffect(() => {
        if (!groupId) return;
        const fetchCollections = async () => {
            try {
                const res = await fetch(`/api/admin/charges/group/${groupId}/collections/${selectedMonthString}`);
                if (!res.ok) return;
                const rows: { type: string; total_paid: string; total_fines: string; payment_count: string }[] = await res.json();

                const summary = { cuotas: 0, gestion: 0, agasajo: 0, capital: 0, interes: 0, actividad: 0, multas: 0 };

                rows.forEach(row => {
                    const paid = Number(row.total_paid || 0);
                    const fines = Number(row.total_fines || 0);

                    switch (row.type) {
                        case 'fee': case 'Cuota':
                            summary.cuotas += paid;
                            break;
                        case 'adminFee': case 'admin_fee':
                            summary.gestion += paid;
                            break;
                        case 'agasajo': case 'Agasajo':
                            summary.agasajo += paid;
                            break;
                        case 'loan_capital':
                            summary.capital += paid;
                            break;
                        case 'loan_interest':
                            summary.interes += paid;
                            break;
                        case 'extra_activity':
                            summary.actividad += paid;
                            break;
                        case 'fine':
                            summary.multas += paid;
                            break;
                    }
                    if (fines > 0) summary.multas += fines;
                });

                setMonthlySummary(summary);
            } catch (err) {
                console.error('Failed to fetch collections:', err);
            }
        };
        fetchCollections();
    }, [groupId, selectedMonthString, collectionsRefresh]);

    const totalCollected = monthlySummary.cuotas + monthlySummary.gestion + monthlySummary.agasajo + monthlySummary.capital + monthlySummary.interes + monthlySummary.actividad + monthlySummary.multas;

    return (
        <div className="flex flex-col gap-4 sm:gap-6">
            {/* Header Actions */}
            <div className="flex flex-col gap-3 sm:gap-5 sm:mb-2 w-full">
                <div className="flex flex-col gap-3 sm:gap-4 w-full">
                    <div className="hidden sm:block">
                        <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                            <CreditCard className="w-8 h-8 text-emerald-600" />
                            Caja del Grupo
                        </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 w-full">
                        <div className="relative group min-w-0 w-full flex-1 sm:min-w-[260px]">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
                            <input
                                type="text"
                                placeholder="Buscar socio..."
                                aria-label="Buscar socio"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-12 pr-6 py-3 bg-white border border-slate-200 rounded-2xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all shadow-sm"
                            />
                        </div>
                        <div className="hidden w-full flex-wrap items-center gap-2 sm:flex sm:w-auto sm:gap-3">
                            <button
                                onClick={() => setShowHistoryModal(true)}
                                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 font-bold text-slate-700 shadow-sm transition-all hover:border-slate-300 hover:text-slate-900 active:scale-95 sm:flex-none sm:px-6"
                            >
                                <FileText className="w-5 h-5 text-slate-400" />
                                Historial
                            </button>
                            <button
                                onClick={() => setShowEventsModal(true)}
                                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 font-bold text-slate-700 shadow-sm transition-all hover:border-slate-300 hover:text-slate-900 active:scale-95 sm:flex-none sm:px-6"
                            >
                                <Activity className="w-5 h-5 text-slate-400" />
                                Eventos
                            </button>
                        </div>
                    </div>

                    {/* Celular: todas las herramientas de Caja en una fila deslizable de un toque,
                        en vez de un desplegable + dos botones grandes encima de la lista. */}
                    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:hidden" role="toolbar" aria-label="Herramientas de Caja">
                        {([
                            { on: canCreateValues, label: 'Crear valores', icon: CalendarPlus, onClick: () => setShowCycleCharges(true) },
                            { on: groupConfig?.fees?.enabled, label: 'Aportes', icon: Wallet, onClick: () => setShowAportesModal(true) },
                            { on: groupConfig?.loans?.enabled, label: 'Préstamos', icon: Landmark, badge: pendingLoanRequests, onClick: () => { setPrestamosView(pendingLoanRequests > 0 ? 'requests' : 'summary'); setShowPrestamosModal(true); } },
                            { on: groupConfig?.adminFee?.enabled, label: 'Gestión', icon: Briefcase, onClick: () => setShowGestionModal(true) },
                            { on: groupConfig?.extraActivity?.enabled, label: 'Actividad', icon: PartyPopper, onClick: () => setShowActividadModal(true) },
                            { on: true, label: 'Historial', icon: FileText, onClick: () => setShowHistoryModal(true) },
                            { on: true, label: 'Eventos', icon: Activity, onClick: () => setShowEventsModal(true) },
                        ]).filter(b => b.on).map(b => {
                            const Icon = b.icon;
                            return (
                                <button key={b.label} type="button" onClick={b.onClick} className="press flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm active:bg-emerald-50">
                                    <Icon className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                                    {b.label}
                                    {'badge' in b && b.badge ? <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-black text-white">{b.badge}</span> : null}
                                </button>
                            );
                        })}
                    </div>

                    {/* Vistas anuales por concepto -- protagonistas: abren el modal con la
                        matriz miembro × mes + las acciones de gestión de cada área. */}
                    {pendingLoanRequests > 0 && (
                        <button
                            onClick={() => { setPrestamosView('requests'); setShowPrestamosModal(true); }}
                            className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left transition hover:bg-amber-100"
                        >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white"><Landmark className="h-4 w-4" /></span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-black text-amber-900">
                                    {pendingLoanRequests === 1 ? '1 solicitud de préstamo por revisar' : `${pendingLoanRequests} solicitudes de préstamo por revisar`}
                                </span>
                                <span className="block text-xs font-bold text-amber-700">Apruébalas o recházalas en Préstamos → Solicitudes</span>
                            </span>
                        </button>
                    )}

                    <div className="hidden sm:contents"><MobileDisclosure title="Gestión anual"><div className="flex flex-col gap-1.5 w-full">
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Vista anual por concepto</span>
                            {canCreateValues && (
                                <button type="button" onClick={() => setShowCycleCharges(true)}
                                    className="flex items-center gap-2 rounded-xl bg-[#1E4D2B] px-4 py-2 text-sm font-bold text-[#F6F5F0] shadow-sm transition hover:bg-[#173C21] active:scale-95">
                                    <CalendarPlus className="h-4 w-4 text-[#C9A24A]" aria-hidden="true" /> Crear valores del año
                                </button>
                            )}
                        </div>
                        {/* Tantas columnas como conceptos activos: 3 conceptos llenan la fila en vez de dejar un hueco. */}
                        <div className="flex w-full flex-wrap gap-2.5 [&>*]:min-w-[160px] [&>*]:flex-1 [&>*]:basis-0">
                            {([
                                { on: groupConfig?.fees?.enabled, label: 'Aportes', icon: Wallet, onClick: () => setShowAportesModal(true) },
                                { on: groupConfig?.adminFee?.enabled, label: 'Gestión', icon: Briefcase, onClick: () => setShowGestionModal(true) },
                                { on: groupConfig?.loans?.enabled, label: 'Préstamos', icon: Landmark, badge: pendingLoanRequests, onClick: () => { setPrestamosView(pendingLoanRequests > 0 ? 'requests' : 'summary'); setShowPrestamosModal(true); } },
                                { on: groupConfig?.extraActivity?.enabled, label: 'Actividad Extra', icon: PartyPopper, onClick: () => setShowActividadModal(true) },
                            ]).filter(b => b.on).map(b => {
                                const Icon = b.icon;
                                return (
                                    <button
                                        key={b.label}
                                        onClick={b.onClick}
                                        className="group flex items-center gap-2.5 bg-white text-slate-700 border border-slate-200 pl-3 pr-4 py-2.5 rounded-2xl font-bold text-sm shadow-sm hover:shadow-md hover:border-emerald-300 hover:text-emerald-700 transition-all active:scale-95"
                                    >
                                        <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:bg-emerald-100 transition-colors shrink-0">
                                            <Icon className="w-4 h-4" />
                                        </span>
                                        {b.label}
                                        {'badge' in b && b.badge ? (
                                            <span className="ml-auto rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-white" title="Solicitudes de préstamo por revisar">{b.badge}</span>
                                        ) : null}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    </MobileDisclosure></div>
                    {/* Filtro de la tabla del mes (secundario) */}
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="hidden text-[10px] font-black text-slate-400 uppercase tracking-widest sm:inline">Concepto</span>
                        <div className="grid w-full grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 sm:flex sm:w-auto sm:overflow-x-auto" role="group" aria-label="Filtrar por concepto">
                            {([
                                { key: 'all', label: 'Todos' },
                                { key: 'aportes', label: 'Aportes' },
                                { key: 'prestamos', label: 'Préstamos' },
                                { key: 'actividad', label: 'Actividad Extra' },
                            ] as const).map(opt => (
                                <button
                                    key={opt.key}
                                    onClick={() => setConceptFilter(opt.key)}
                                    aria-pressed={conceptFilter === opt.key}
                                    className={`min-h-11 min-w-0 truncate px-1 sm:min-h-0 sm:shrink-0 sm:px-3 py-2 rounded-lg text-[13px] sm:text-xs font-bold transition-all ${conceptFilter === opt.key
                                        ? 'bg-white text-emerald-700 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-800'}`}
                                >
                                    {opt.key === 'actividad' ? <><span className="sm:hidden">Actividad</span><span className="hidden sm:inline">Actividad Extra</span></> : opt.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            <div className="order-last sm:order-none"><MobileDisclosure title="Recaudación del mes" value={`$${totalCollected.toFixed(2)}`}>
            {/* Monthly Collection Summary Cards */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <TrendingUp className="w-5 h-5 text-emerald-600" />
                        <h3 className="text-sm font-black text-slate-700 uppercase tracking-wider">Recaudación del Mes</h3>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-400">Total:</span>
                        <span className="text-lg font-black text-emerald-700">${totalCollected.toFixed(2)}</span>
                    </div>
                </div>

                {/* Barra de proporción: peso visual de cada concepto sobre el total del mes */}
                {totalCollected > 0.009 && (
                    <div className="px-5 pt-4">
                        <div className="flex h-2.5 w-full rounded-full overflow-hidden bg-slate-100">
                            {[
                                { label: 'Cuotas', value: monthlySummary.cuotas, bar: 'bg-emerald-500' },
                                { label: 'Gestión', value: monthlySummary.gestion, bar: 'bg-slate-400' },
                                { label: 'Agasajo', value: monthlySummary.agasajo, bar: 'bg-violet-500' },
                                { label: 'Capital', value: monthlySummary.capital, bar: 'bg-blue-500' },
                                { label: 'Interés', value: monthlySummary.interes, bar: 'bg-amber-500' },
                                { label: 'Actividad', value: monthlySummary.actividad, bar: 'bg-teal-500' },
                                { label: 'Multas', value: monthlySummary.multas, bar: 'bg-rose-500' },
                            ].filter(s => s.value > 0.009).map(s => (
                                <div
                                    key={s.label}
                                    className={`${s.bar} h-full`}
                                    style={{ width: `${(s.value / totalCollected) * 100}%` }}
                                    title={`${s.label}: $${s.value.toFixed(2)} (${((s.value / totalCollected) * 100).toFixed(0)}%)`}
                                />
                            ))}
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-2 gap-px bg-slate-100 sm:grid-cols-3 xl:grid-cols-7">
                    {[
                        { label: 'Cuotas', value: monthlySummary.cuotas, icon: DollarSign, color: 'emerald' },
                        { label: 'Gestión', value: monthlySummary.gestion, icon: Briefcase, color: 'slate' },
                        { label: 'Agasajo', value: monthlySummary.agasajo, icon: Gift, color: 'violet' },
                        { label: 'Capital', value: monthlySummary.capital, icon: Landmark, color: 'blue' },
                        { label: 'Interés', value: monthlySummary.interes, icon: Percent, color: 'amber' },
                        { label: 'Actividad', value: monthlySummary.actividad, icon: PartyPopper, color: 'teal' },
                        { label: 'Multas', value: monthlySummary.multas, icon: AlertTriangle, color: 'rose' },
                    ].map((item) => {
                        const Icon = item.icon;
                        const colorMap: Record<string, { bg: string; icon: string; text: string; label: string }> = {
                            emerald: { bg: 'bg-emerald-50', icon: 'text-emerald-500', text: 'text-emerald-700', label: 'text-emerald-600' },
                            slate: { bg: 'bg-slate-50', icon: 'text-slate-400', text: 'text-slate-700', label: 'text-slate-500' },
                            violet: { bg: 'bg-violet-50', icon: 'text-violet-500', text: 'text-violet-700', label: 'text-violet-600' },
                            blue: { bg: 'bg-blue-50', icon: 'text-blue-500', text: 'text-blue-700', label: 'text-blue-600' },
                            amber: { bg: 'bg-amber-50', icon: 'text-amber-500', text: 'text-amber-700', label: 'text-amber-600' },
                            teal: { bg: 'bg-teal-50', icon: 'text-teal-500', text: 'text-teal-700', label: 'text-teal-600' },
                            rose: { bg: 'bg-rose-50', icon: 'text-rose-500', text: 'text-rose-700', label: 'text-rose-600' },
                        };
                        const colors = colorMap[item.color];
                        return (
                            <div key={item.label} className="flex flex-col items-center gap-2 bg-white p-3 transition-colors hover:bg-slate-50/50 sm:p-4">
                                <div className={`w-9 h-9 rounded-xl ${colors.bg} flex items-center justify-center`}>
                                    <Icon className={`w-4.5 h-4.5 ${colors.icon}`} />
                                </div>
                                <div className="text-center">
                                    <p className={`text-lg font-black tracking-tight ${colors.text}`}>
                                        ${item.value.toFixed(2)}
                                    </p>
                                    <p className={`text-[10px] font-bold uppercase tracking-widest ${colors.label}`}>
                                        {item.label}
                                    </p>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Main Table */}
            </MobileDisclosure></div>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-2 sm:p-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                    <button
                        onClick={() => navigateMonth('prev')}
                        disabled={selectedMonthDate.getMonth() === 0}
                        aria-label="Mes anterior"
                        className="flex h-11 w-11 items-center justify-center hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>

                    <div className="flex flex-col items-center">
                        <h3 className="text-base sm:text-lg font-bold text-slate-800 gap-2 flex items-center capitalize">
                            <Calendar className="w-5 h-5 text-emerald-600" />
                            {selectedMonthDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}
                        </h3>
                    </div>

                    <div className="flex items-center gap-1 sm:gap-4">
                        <button
                            onClick={() => fetchFees && fetchFees()}
                            className="hidden h-11 w-11 items-center justify-center hover:bg-white hover:shadow-sm rounded-lg transition-all text-slate-400 hover:text-emerald-600 group sm:flex"
                            title="Refrescar datos"
                            aria-label="Refrescar datos"
                        >
                            <TrendingUp className="w-5 h-5 group-active:rotate-180 transition-transform" />
                        </button>
                        <button
                            onClick={() => navigateMonth('next')}
                            disabled={selectedMonthDate.getMonth() === 11}
                            aria-label="Mes siguiente"
                            className="flex h-11 w-11 items-center justify-center hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                            <ArrowLeft className="w-5 h-5 rotate-180" />
                        </button>
                    </div>
                </div>

                <div className="divide-y divide-slate-100 lg:hidden">
                    {groupedByMember.length === 0 && <p className="p-8 text-center text-sm text-slate-500">Sin miembros en este grupo.</p>}
                    {groupedByMember.map(group => (
                        <article key={group.memberId} className={`px-4 py-3 sm:p-5 ${suspendedIds.has(group.memberId) ? 'bg-rose-50/50' : ''} ${nestedIds.has(group.memberId) ? '!border-t-0 bg-[#FBF7EC]/50 pl-10 sm:pl-14 relative before:absolute before:left-6 before:top-0 before:h-7 before:w-3 before:rounded-bl-lg before:border-b-2 before:border-l-2 before:border-[#C9A24A]/60 sm:before:left-9' : ''}`}>
                            {(() => {
                                const memberPending = roundMoney(group.rows.reduce((sum, row) => sum + row.totalPending, 0));
                                const memberOverdue = group.rows.some(row => row.daysOverdue > 0 || row.status === 'overdue');
                                return (
                                    <button onClick={() => setSelectedMemberId(group.memberId)} className="press flex min-h-12 w-full items-center gap-3 text-left" aria-label={`Cobrar a ${group.memberName}`}>
                                        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-black ${getAvatarColor(group.firstName, group.lastName)}`}>{shownInitials(group)}</span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block break-words font-bold leading-snug text-slate-900">{shownName(group)}</span>
                                            {group.rows.length === 0
                                                ? <span className="text-xs font-semibold text-emerald-700">Al día este mes</span>
                                                : <span className={`text-xs font-semibold ${memberOverdue ? 'text-rose-700' : 'text-amber-700'}`}>{group.rows.length} {group.rows.length === 1 ? 'cargo' : 'cargos'} · {memberOverdue ? 'vencido' : 'pendiente'}</span>}
                                        </span>
                                        {group.rows.length > 0 && <span className={`shrink-0 font-mono text-base font-black ${memberOverdue ? 'text-rose-700' : 'text-slate-900'}`}>${memberPending.toFixed(2)}</span>}
                                        <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                                    </button>
                                );
                            })()}
                            {suspendedIds.has(group.memberId) && <div className="mt-2 flex flex-wrap items-center gap-2"><MemberStatusBadge status="suspended" />{onOpenSuspensionDetails && <button type="button" onClick={() => onOpenSuspensionDetails(group.memberId)} className="min-h-11 rounded-lg px-2 text-sm font-bold text-rose-800 underline underline-offset-2 hover:bg-rose-100">Ver detalle de suspensión</button>}</div>}
                            {group.pendingReceipt && <p className="mt-2 rounded-lg bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700">Comprobante detectado{group.pendingReceipt.parsedAmount !== null ? ` · $${group.pendingReceipt.parsedAmount.toFixed(2)}` : ''}</p>}
                            {group.rows.length > 0 && <ul className="mt-2 space-y-1 pl-14">{group.rows.map(row => <li key={row.chargeId} className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 text-slate-600">{row.typeLabel}{row.isCarry ? ' · Acumulado' : ''}{row.status === 'partial' ? ' · Parcial' : ''}</span><span className="shrink-0 text-right font-mono font-semibold text-slate-800">${row.totalPending.toFixed(2)}{row.fine > 0 && <span className="block text-xs font-semibold text-rose-600">incl. ${row.fine.toFixed(2)} multa</span>}</span></li>)}</ul>}
                        </article>
                    ))}
                </div>
                <div className="hidden overflow-x-auto lg:block">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-slate-50/50 border-y border-slate-100">
                                <th className="py-5 px-8 text-[11px] w-[35%] font-black text-slate-400 uppercase tracking-widest">Miembro</th>
                                <th className="py-5 px-6 text-[11px] w-[20%] font-black text-slate-400 uppercase tracking-widest text-center">Concepto</th>
                                <th className="py-5 px-8 text-[11px] w-[25%] font-black text-slate-400 uppercase tracking-widest text-center">Pendiente</th>
                                <th className="py-5 px-6 text-[11px] w-[20%] font-black text-slate-400 uppercase tracking-widest text-center">Estado de Pago</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {groupedByMember.length === 0 ? (
                                <tr>
                                    <td colSpan={4} className="py-24 text-center">
                                        <div className="flex flex-col items-center opacity-30">
                                            <Wallet className="w-16 h-16 mb-4" />
                                            <p className="text-xl font-bold">Sin miembros en este grupo</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                groupedByMember.map((group) => {
                                    const avatarColor = getAvatarColor(group.firstName, group.lastName);
                                    const memberCell = (rowSpan: number) => (
                                        <td className={`py-6 px-8 ${nestedIds.has(group.memberId) ? 'pl-16 bg-[#FBF7EC]/50' : ''}`} rowSpan={rowSpan}>
                                            <button
                                                onClick={() => setSelectedMemberId(group.memberId)}
                                                className={`flex items-center gap-4 text-left w-full group/name ${nestedIds.has(group.memberId) ? 'relative before:absolute before:-left-7 before:-top-10 before:h-16 before:w-5 before:rounded-bl-lg before:border-b-2 before:border-l-2 before:border-[#C9A24A]/60' : ''}`}
                                            >
                                                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-sm shadow-sm border-2 border-white shrink-0 ${avatarColor}`}>
                                                    {shownInitials(group)}
                                                </div>
                                                <div>
                                                    <div className="font-bold text-slate-900 group-hover/name:text-emerald-600 transition-colors">
                                                        {shownName(group)}
                                                    </div>
                                                </div>
                                            </button>
                                            {suspendedIds.has(group.memberId) && <div className="mt-2 ml-16 flex flex-wrap items-center gap-2"><MemberStatusBadge status="suspended" />{onOpenSuspensionDetails && <button type="button" onClick={() => onOpenSuspensionDetails(group.memberId)} className="rounded-lg px-2 py-1 text-xs font-bold text-rose-800 underline underline-offset-2 hover:bg-rose-100">Ver detalle de suspensión</button>}</div>}
                                            {group.pendingReceipt && (
                                                <div className="flex items-center gap-1 mt-1 ml-16 text-indigo-600 bg-indigo-50 border border-indigo-100 pl-2 pr-1 py-0.5 rounded-lg w-fit">
                                                    <MessageCircle className="w-3 h-3" />
                                                    <span className="text-[10px] font-black uppercase tracking-wider">
                                                        Comprobante detectado
                                                        {group.pendingReceipt.parsedAmount !== null && ` · $${group.pendingReceipt.parsedAmount.toFixed(2)}`}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReprocessReceipt(group.pendingReceipt!.intakeId)}
                                                        disabled={reprocessingIntakeId === group.pendingReceipt!.intakeId}
                                                        className="ml-1 text-indigo-400 hover:text-emerald-600 transition-colors disabled:opacity-40"
                                                        title="Reintentar registro automático"
                                                    >
                                                        <RefreshCw className={`w-3 h-3 ${reprocessingIntakeId === group.pendingReceipt!.intakeId ? 'animate-spin' : ''}`} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDismissTargetIntakeId(group.pendingReceipt!.intakeId)}
                                                        className="ml-1 text-indigo-400 hover:text-rose-600 transition-colors"
                                                        title="Descartar comprobante"
                                                    >
                                                        <X className="w-3 h-3" />
                                                    </button>
                                                </div>
                                            )}
                                        </td>
                                    );

                                    if (group.rows.length === 0) {
                                        return (
                                            <tr key={group.memberId} className="hover:bg-slate-50/80 transition-all border-t border-slate-100">
                                                {memberCell(1)}
                                                <td className="py-5 px-6 text-center text-slate-300">—</td>
                                                <td className="py-5 px-8 text-center bg-slate-50/30 text-slate-300">—</td>
                                                <td className="py-5 px-6 text-center align-middle">
                                                    <div className="mx-auto w-fit px-4 py-1.5 rounded-xl flex items-center gap-2 shadow-sm border bg-emerald-50 text-emerald-700 border-emerald-100">
                                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                                        <span className="text-xs font-black uppercase tracking-wider">Pagado</span>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    }

                                    return (
                                    <React.Fragment key={group.memberId}>
                                        {group.rows.map((row, idx) => {
                                            const isFirst = idx === 0;

                                            // Status: overdue, partial, pending
                                            const isOverdue = row.status === 'overdue' || (row.daysOverdue > 0);
                                            const isPartial = row.status === 'partial';

                                            return (
                                                <tr
                                                    key={`${group.memberId}-${row.chargeId}`}
                                                    className={`hover:bg-slate-50/80 transition-all cursor-default group/row ${isFirst ? 'border-t border-slate-100' : 'border-t border-slate-50'}`}
                                                >
                                                    {isFirst && memberCell(group.rows.length)}

                                                    {/* Concept */}
                                                    <td className="py-5 px-6 text-center group/fee">
                                                        <div className="flex flex-col items-center">
                                                            <span className="text-sm font-black text-slate-700">
                                                                {row.typeLabel}
                                                            </span>
                                                            {row.isCarry && (
                                                                <div className="mt-1 bg-amber-50 text-amber-600 text-[9px] font-black px-1.5 py-0.5 rounded uppercase tracking-tighter border border-amber-100">
                                                                    Acumulado
                                                                </div>
                                                            )}
                                                        </div>
                                                    </td>

                                                    {/* Total Pending */}
                                                    <td className="py-5 px-8 text-center align-middle bg-slate-50/30">
                                                        <div className="flex flex-col items-center">
                                                            <span className="text-xl font-black tracking-tighter text-slate-900">
                                                                ${row.totalPending.toFixed(2)}
                                                            </span>
                                                            {row.fine > 0 && (
                                                                <button
                                                                    onClick={() => {
                                                                        // Map charge type to groupConfig key
                                                                        const configKeyMap: Record<string, string> = {
                                                                            'fee': 'fees', 'Cuota': 'fees',
                                                                            'agasajo': 'agasajo', 'Agasajo': 'agasajo',
                                                                            'adminFee': 'adminFee', 'admin_fee': 'adminFee',
                                                                            'loan_payment': 'loans', 'loan_interest': 'loans',
                                                                            'extra_activity': 'extraActivity',
                                                                        };
                                                                        const configKey = configKeyMap[row.type] || 'fees';
                                                                        setLocalFineExplanation({
                                                                            show: true,
                                                                            chargeType: (row.type === 'loan_payment' || row.type === 'loan_interest') ? 'Cuota de Préstamo (Multa sobre Interés)' : row.typeLabel,
                                                                            amount: row.fineBaseAmount,
                                                                            fullAmount: row.pending,
                                                                            dueDate: row.dueDate,
                                                                            daysOverdue: row.daysOverdue,
                                                                            fineType: groupConfig[configKey]?.fineType || 'none',
                                                                            fineAmount: row.fine,
                                                                            memberName: row.memberName,
                                                                        });
                                                                    }}
                                                                    className="text-[10px] font-bold text-rose-500 mt-0.5 whitespace-nowrap hover:underline cursor-pointer"
                                                                >
                                                                    +${row.fine.toFixed(2)} multa
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>

                                                    {/* Status */}
                                                    <td className="py-5 px-6 text-center align-middle">
                                                        {isOverdue ? (
                                                            <div className="mx-auto w-fit px-4 py-1.5 rounded-xl flex items-center gap-2 shadow-sm border bg-rose-50 text-rose-700 border-rose-100">
                                                                <div className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                                                                <span className="text-xs font-black uppercase tracking-wider">Vencido</span>
                                                            </div>
                                                        ) : isPartial ? (
                                                            <div className="mx-auto w-fit px-4 py-1.5 rounded-xl flex items-center gap-2 shadow-sm border bg-amber-50 text-amber-700 border-amber-100">
                                                                <div className="w-2 h-2 rounded-full bg-amber-500" />
                                                                <span className="text-xs font-black uppercase tracking-wider">Parcial</span>
                                                            </div>
                                                        ) : (
                                                            <div className="mx-auto w-fit px-4 py-1.5 rounded-xl flex items-center gap-2 shadow-sm border bg-amber-50 text-amber-700 border-amber-100">
                                                                <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                                                                <span className="text-xs font-black uppercase tracking-wider">Pendiente</span>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </React.Fragment>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Modals */}
            <FineExplanationModal
                fineExplanation={localFineExplanation}
                onClose={() => setLocalFineExplanation(null)}
                groupConfig={groupConfig}
            />

            {groupId && (
                <VoucherHistoryModal
                    isOpen={showHistoryModal}
                    onClose={() => setShowHistoryModal(false)}
                    groupId={groupId}
                    refreshTrigger={voucherRefreshTrigger}
                    onVoucherDeleted={() => handlePaymentComplete(true)}
                />
            )}

            {groupId && (
                <EventsModal
                    isOpen={showEventsModal}
                    onClose={() => setShowEventsModal(false)}
                    groupId={groupId}
                    selectedMonthDate={selectedMonthDate}
                    navigateMonth={navigateMonth}
                    refreshTrigger={voucherRefreshTrigger}
                />
            )}

            <MemberPaymentPanel
                isOpen={!!selectedMemberId}
                initialMemberId={selectedMemberId || undefined}
                onClose={closePaymentPanel}
                onPaymentComplete={handlePaymentComplete}
                fees={fees}
                members={members}
                groupConfig={groupConfig}
                currentTime={currentTime}
                currentPeriod={`${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`}
                groupId={groupId}
                loans={loans}
                externalRefreshTrigger={voucherRefreshTrigger}
            />

            <DismissReceiptModal
                isOpen={!!dismissTargetIntakeId}
                onClose={() => setDismissTargetIntakeId(null)}
                onConfirm={handleDismissReceipt}
                submitting={dismissing}
            />

            {/* ─── Modales anuales por concepto ─── */}
            {showCycleCharges && canCreateValues && (
                <CycleChargesPanel
                    groupSlug={slug!}
                    cycleYear={cycleYear!}
                    groupConfig={groupConfig}
                    roster={rosterMembers!}
                    fees={fees}
                    onClose={() => setShowCycleCharges(false)}
                    onCreated={() => onChargesCreated?.()}
                />
            )}

            {handleDeleteMonthlyCharges && setShowUnifiedConfig && rosterMembers && (
                <AportesAnnualModal
                    cycleYear={cycleYear}
                    isOpen={showAportesModal}
                    onClose={() => setShowAportesModal(false)}
                    members={members}
                    fees={fees}
                    groupConfig={groupConfig}
                    groupName={groupName || ''}
                    currentTime={currentTime}
                    getAvatarColor={getAvatarColor}
                    onSelectMember={(id) => setSelectedMemberId(id)}
                    onCreateValues={canCreateValues ? () => setShowCycleCharges(true) : undefined}
                    handleDeleteMonthlyCharges={handleDeleteMonthlyCharges}
                    setShowUnifiedConfig={setShowUnifiedConfig}
                    newDueDate={newDueDate || ''}
                    setNewDueDate={setNewDueDate || (() => {})}
                    selectedDueDateTypes={selectedDueDateTypes || []}
                    setSelectedDueDateTypes={setSelectedDueDateTypes || (() => {})}
                    updatingDueDate={!!updatingDueDate}
                    handleUpdateDueDate={handleUpdateDueDate || (() => {})}
                    showEditDueDateModal={!!showEditDueDateModal}
                    setShowEditDueDateModal={setShowEditDueDateModal || (() => {})}
                />
            )}

            {setShowUnifiedConfig && (
                <GestionAnnualModal
                    cycleYear={cycleYear}
                    groupId={groupId}
                    isOpen={showGestionModal}
                    onClose={() => setShowGestionModal(false)}
                    members={members}
                    fees={fees}
                    groupConfig={groupConfig}
                    currentTime={currentTime}
                    getAvatarColor={getAvatarColor}
                    onSelectMember={(id) => setSelectedMemberId(id)}
                    setShowUnifiedConfig={setShowUnifiedConfig}
                    onCreateValues={canCreateValues ? () => setShowCycleCharges(true) : undefined}
                />
            )}

            {liquidity && handleLoanRequest && handleRestructureSuccess && handleDeleteLoan && setLoanToDelete && handleApproveLoanRequest && handleRejectLoanRequest && (
                <PrestamosAnnualModal
                    cycleYear={cycleYear}
                    groupId={groupId}
                    isOpen={showPrestamosModal}
                    onClose={() => setShowPrestamosModal(false)}
                    members={rosterMembers || members}
                    fees={fees}
                    loans={loans}
                    liquidity={liquidity}
                    groupConfig={groupConfig}
                    currentTime={currentTime}
                    getAvatarColor={getAvatarColor}
                    onSelectMember={(id) => setSelectedMemberId(id)}
                    handleLoanRequest={handleLoanRequest}
                    handleRestructureSuccess={handleRestructureSuccess}
                    loanToDelete={loanToDelete}
                    setLoanToDelete={setLoanToDelete}
                    handleDeleteLoan={handleDeleteLoan}
                    loanRequests={loanRequests}
                    handleApproveLoanRequest={handleApproveLoanRequest}
                    handleRejectLoanRequest={handleRejectLoanRequest}
                    initialView={prestamosView}
                    capitalBooks={capitalBooks}
                />
            )}

            {groupId && slug && (
                <ActividadAnnualModal
                    cycleYear={cycleYear}
                    isOpen={showActividadModal}
                    onClose={() => setShowActividadModal(false)}
                    groupId={groupId}
                    slug={slug}
                    members={rosterMembers || members}
                    fees={fees}
                    groupConfig={groupConfig}
                    currentTime={currentTime}
                    getAvatarColor={getAvatarColor}
                    onSelectMember={(id) => setSelectedMemberId(id)}
                    onDataChanged={() => { if (fetchFees) fetchFees(); setCollectionsRefresh(prev => prev + 1); }}
                />
            )}

        </div>
    );
}
