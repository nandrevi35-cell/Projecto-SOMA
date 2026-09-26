'use client';

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { X, Users, ChevronRight, ChevronDown, DollarSign, CheckCircle2, Search, ArrowLeft, Calendar, Check, Pencil, Loader2, Upload, MessageCircle, ZoomIn, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { Fee, Member } from '@/app/admin/groups/[slug]/types';
import { calculateFine, checkOverdue, calculateDaysOverdue, getFineConfig, computeLoanSplit } from '@/utils/financialUtils';
import { r2, chargePendingMax, capAndOverflow, distributeVirtualAllocation } from '@/lib/paymentAllocation';
import ReceiptOCRModal from './ReceiptOCRModal';
import ImageLightbox from '@/components/common/ImageLightbox';
import DismissReceiptModal from './DismissReceiptModal';

interface ExtractedReceiptData {
    transactionId: string;
    amount: number | undefined;
    date: string;
    originName: string;
    originAccount: string;
    destinationName: string;
    destinationAccount: string;
    bankName: string;
    rawText: string;
}

interface PendingReceiptDetail {
    intakeId: string;
    imagePath: string;
    parsed: {
        amount: number | null;
        date: string | null;
        bankName: string | null;
        transactionId: string | null;
        originName: string | null;
        originAccount: string | null;
        destinationName: string | null;
        destinationAccount: string | null;
    };
    allocation: {
        strategy: string;
        allocations: Array<{ chargeId: string; amount: number; fine: number }>;
        leftoverAmount: number;
        familyBreakdown?: { leaderCurrent: number; familyCurrent: number; unassigned: number };
    };
}

// Un color fijo por posición para distinguir visualmente cada comprobante pendiente de
// un mismo miembro -- no hace falta que sea estable entre refetch, solo diferenciable
// en el momento (se cicla si por algún motivo hay más de 4 a la vez, caso raro).
const RECEIPT_COLORS = [
    { dot: 'bg-indigo-500', ring: 'ring-indigo-400', border: 'border-indigo-300', bg: 'bg-indigo-50', text: 'text-indigo-700' },
    { dot: 'bg-amber-500', ring: 'ring-amber-400', border: 'border-amber-300', bg: 'bg-amber-50', text: 'text-amber-700' },
    { dot: 'bg-violet-500', ring: 'ring-violet-400', border: 'border-violet-300', bg: 'bg-violet-50', text: 'text-violet-700' },
    { dot: 'bg-cyan-500', ring: 'ring-cyan-400', border: 'border-cyan-300', bg: 'bg-cyan-50', text: 'text-cyan-700' },
];

interface MemberPaymentPanelProps {
    isOpen: boolean;
    onClose: () => void;
    fees: Fee[];
    members: Member[];
    groupConfig: any;
    currentTime: Date;
    currentPeriod: string;
    // keepOpen=true cuando al miembro le quedan más comprobantes de WhatsApp por
    // resolver -- el padre no debería cerrar el panel en ese caso.
    onPaymentComplete?: (keepOpen?: boolean) => void;
    groupId?: string;
    loans?: any[];
    // Al venir de "Revisar Pagos" el miembro ya está elegido -- salta la pantalla de
    // selección y dispara el auto-fetch de un comprobante de WhatsApp pendiente.
    initialMemberId?: string;
    // Mismo contador que dispara el refresco de VoucherHistory/el badge "Comprobante
    // detectado" en PagosTab -- si algo externo a este modal cambia el estado de un
    // comprobante (ej. se borra un voucher desde Historial mientras este panel sigue
    // abierto), sin esto el panel quedaba mostrando datos viejos hasta recargar la
    // página entera.
    externalRefreshTrigger?: number;
}

interface PaymentAllocation {
    feeId: string;
    amount: number;
    maxAmount: number;
}

export default function MemberPaymentPanel({
    isOpen,
    onClose,
    fees,
    members,
    groupConfig,
    currentTime,
    currentPeriod,
    onPaymentComplete,
    groupId,
    loans = [],
    initialMemberId,
    externalRefreshTrigger,
}: MemberPaymentPanelProps) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
    const [expandedPeriods, setExpandedPeriods] = useState<Set<string>>(new Set());
    const [allocations, setAllocations] = useState<Record<string, PaymentAllocation>>({});
    const [editingFeeId, setEditingFeeId] = useState<string | null>(null);
    const [editAmount, setEditAmount] = useState('');

    // El comprobante ya no llega como prop desde PagosTab: o se auto-detecta (comprobante
    // de WhatsApp pendiente para el miembro preseleccionado) o el admin lo sube a mano
    // acá mismo con "Subir comprobante" -- ver los dos efectos/handlers más abajo.
    const [receiptData, setReceiptData] = useState<ExtractedReceiptData | null>(null);
    const [manualAmount, setManualAmount] = useState('');
    const [receiptImage, setReceiptImage] = useState<string | null>(null);
    const [intakeId, setIntakeId] = useState<string | null>(null);
    const [showReceiptModal, setShowReceiptModal] = useState(false);
    const [isLoadingPendingReceipt, setIsLoadingPendingReceipt] = useState(false);
    const [showImageLightbox, setShowImageLightbox] = useState(false);
    // Todos los comprobantes de WhatsApp sin resolver de este miembro (no solo el más
    // reciente) -- el "activo" (el que se está por confirmar) es el que llena
    // receiptData/receiptImage/intakeId de arriba.
    const [pendingReceipts, setPendingReceipts] = useState<PendingReceiptDetail[]>([]);
    const [activeIntakeId, setActiveIntakeId] = useState<string | null>(null);

    const parsedManualAmount = Number(manualAmount);
    const paymentBudget = receiptData?.amount ?? (Number.isFinite(parsedManualAmount) ? Math.max(0, parsedManualAmount) : 0);
    const activeReceiptColorIndex = pendingReceipts.findIndex(r => r.intakeId === activeIntakeId);
    const activeReceiptColor = activeReceiptColorIndex >= 0 ? RECEIPT_COLORS[activeReceiptColorIndex % RECEIPT_COLORS.length] : null;
    const activeFamilyBreakdown = pendingReceipts.find(r => r.intakeId === activeIntakeId)?.allocation.familyBreakdown;

    // Aviso no bloqueante: la fecha impresa en el comprobante puede legítimamente
    // variar por unos días alrededor del corte de mes -- por eso solo se avisa cuando
    // la diferencia es mayor a 1 mes, nunca se bloquea el botón de pagar.
    let receiptDateWarning: string | null = null;
    if (receiptData?.date) {
        const receiptDateObj = new Date(`${receiptData.date}T00:00:00`);
        if (!isNaN(receiptDateObj.getTime())) {
            const receiptPeriodKey = `${receiptDateObj.getFullYear()}-${String(receiptDateObj.getMonth() + 1).padStart(2, '0')}`;
            const [ry, rm] = receiptPeriodKey.split('-').map(Number);
            const [cy, cm] = currentPeriod.split('-').map(Number);
            const monthDiff = Math.abs((cy - ry) * 12 + (cm - rm));
            if (monthDiff > 1) {
                const label = receiptDateObj.toLocaleDateString('es-EC', { day: '2-digit', month: 'long', year: 'numeric' });
                receiptDateWarning = `La fecha del comprobante (${label}) no coincide con el período seleccionado -- revisa antes de confirmar.`;
            }
        }
    }

    const clearActiveReceipt = useCallback(() => {
        setReceiptData(null);
        setReceiptImage(null);
        setIntakeId(null);
        setActiveIntakeId(null);
        setManualAmount('');
        setAllocations({});
    }, []);

    const applyReceipt = useCallback((item: PendingReceiptDetail) => {
        setReceiptData({
            transactionId: item.parsed.transactionId || '',
            amount: item.parsed.amount ?? undefined,
            date: item.parsed.date || '',
            originName: item.parsed.originName || '',
            originAccount: item.parsed.originAccount || '',
            destinationName: item.parsed.destinationName || '',
            destinationAccount: item.parsed.destinationAccount || '',
            bankName: item.parsed.bankName || '',
            rawText: '',
        });
        setReceiptImage(`/api/admin/receipt-review/${item.intakeId}/image`);
        setIntakeId(item.intakeId);
        setActiveIntakeId(item.intakeId);
        setManualAmount('');

        // Blindaje: la propuesta del comprobante puede venir mal repartida (ej. un pago
        // de préstamo con capital recibiendo parte de lo que era del interés). Nunca se
        // asigna a un cargo más que su pendiente REAL (base + multa): se topa cada cargo
        // a ese máximo y el excedente rebalsa al siguiente cargo de la propuesta que
        // tenga espacio. Así el capital nunca puede pasarse de su monto.
        // Blindaje anti-doble-cobro extraído a lib/paymentAllocation (testeado): topa cada
        // cargo a su pendiente real (base + multa) y rebalsa el excedente al siguiente con espacio.
        const proposals = capAndOverflow(item.allocation.allocations.map(a => ({
            chargeId: a.chargeId,
            amount: a.amount,
            max: chargePendingMax(fees.find(f => f.id === a.chargeId), a.amount, a.fine || 0),
        })));

        const preAllocations: Record<string, PaymentAllocation> = {};
        proposals.forEach(p => {
            const fee = fees.find(f => f.id === p.chargeId);
            const owner = fee ? members.find(m => m.id === fee.user_id) : undefined;
            const isSuspendedCapital = fee?.type === 'loan_capital' && owner?.status === 'suspended';
            const displayId = isSuspendedCapital && fee
                ? `sum-suspended-capital|${fee.user_id}|${currentPeriod}`
                : p.chargeId;
            const displayMax = isSuspendedCapital && fee
                ? r2(fees
                    .filter(f => f.user_id === fee.user_id && f.type === 'loan_capital' && f.status !== 'paid')
                    .reduce((sum, f) => sum + Number(f.amount) - (Number(f.paid_amount || 0) - Number(f.fine_amount || 0)), 0))
                : r2(p.max);
            const previous = preAllocations[displayId];
            preAllocations[displayId] = {
                feeId: displayId,
                amount: r2((previous?.amount || 0) + p.amount),
                maxAmount: displayMax,
            };
        });
        setAllocations(preAllocations);
    }, [fees, members, currentPeriod]);

    // Trae (o refresca) la lista completa de comprobantes pendientes de este miembro.
    // Se reusa tanto al abrir el panel como después de confirmar un pago -- volver a
    // pedirle al backend en vez de reusar la asignación propuesta que ya teníamos en
    // memoria es lo que garantiza que, si el 2do comprobante compartía un cargo con el
    // 1ro, su propuesta se recalcule contra los cargos YA actualizados (evita ofrecer
    // pagar dos veces el mismo cargo).
    const loadPendingReceipts = useCallback(async (memberId: string): Promise<PendingReceiptDetail[]> => {
        if (!groupId) return [];
        setIsLoadingPendingReceipt(true);
        try {
            const res = await fetch(`/api/admin/receipt-review/pending-for-member?groupId=${groupId}&userId=${memberId}`, { cache: 'no-store' });
            const data = res.ok ? await res.json() : [];
            const list: PendingReceiptDetail[] = Array.isArray(data) ? data : [];
            setPendingReceipts(list);
            if (list.length > 0) applyReceipt(list[0]);
            else clearActiveReceipt();
            return list;
        } catch {
            setPendingReceipts([]);
            return [];
        } finally {
            setIsLoadingPendingReceipt(false);
        }
    }, [groupId, applyReceipt, clearActiveReceipt]);

    // Al abrir con un miembro ya elegido (desde Pagos): saltar la pantalla de selección
    // y buscar si el sistema automático ya detectó comprobante(s) de WhatsApp para esa
    // persona en este grupo -- si hay, se pre-llena todo (monto, banco, imagen,
    // asignación ya calculada) y el admin solo tiene que confirmar.
    useEffect(() => {
        if (!isOpen || !initialMemberId || !groupId) return;
        setSelectedMemberId(initialMemberId);
        let cancelled = false;
        loadPendingReceipts(initialMemberId).then(() => {
            if (cancelled) return;
        });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, initialMemberId, groupId]);

    // Re-consulta los comprobantes pendientes del miembro activo cuando algo FUERA de
    // este modal cambia el estado de un comprobante (ej. se borra un voucher desde
    // Historial mientras este panel sigue abierto) -- mismo contador que ya usan
    // VoucherHistory y el badge de PagosTab, así todo queda sincronizado sin depender
    // de cerrar y reabrir el panel.
    useEffect(() => {
        if (!isOpen || !selectedMemberId || externalRefreshTrigger === undefined) return;
        loadPendingReceipts(selectedMemberId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [externalRefreshTrigger]);

    const [dismissTargetIntakeId, setDismissTargetIntakeId] = useState<string | null>(null);
    const [dismissingReceipt, setDismissingReceipt] = useState(false);
    const handleDismissReceipt = async (reason: string) => {
        if (!dismissTargetIntakeId || !selectedMemberId) return;
        setDismissingReceipt(true);
        try {
            const res = await fetch(`/api/admin/receipt-review/${dismissTargetIntakeId}/dismiss`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason }),
            });
            if (res.ok) {
                await loadPendingReceipts(selectedMemberId);
                setDismissTargetIntakeId(null);
                // Sin esto, PagosTab (el badge "Comprobante detectado" en la tabla de
                // atrás) y VoucherHistory quedaban con el estado viejo hasta cerrar
                // este modal o recargar la página entera -- keepOpen=true porque el
                // admin sigue en este panel, no hay que cerrarlo.
                if (onPaymentComplete) onPaymentComplete(true);
            }
        } catch (err) {
            console.error('Failed to dismiss receipt:', err);
        } finally {
            setDismissingReceipt(false);
        }
    };

    // Fine calculation logic moved to src/utils/financialUtils.ts

    // Get the correct base amount for fine calculation
    // For loan_payment: use only the interest portion, not the full installment
    const getFineBaseAmount = (fee: Fee): number => {
        if (fee.type === 'loan_payment') {
            const loanIdMatch = fee.notes?.match(/Préstamo\s+([a-f0-9-]+)/i);
            const loanId = loanIdMatch?.[1];
            const loan = loanId
                ? loans.find((l: any) => l.id === loanId)
                : loans.find((l: any) => l.user_id === fee.user_id && (l.status === 'active' || l.status === 'approved'));
            if (loan) {
                return computeLoanSplit(loan).interestPerMonth;
            }
        }
        return Number(fee.amount);
    };

    // === Helpers ===
    const getMemberFullName = (member: Member | undefined) => {
        if (!member) return 'Desconocido';
        return `${member.last_name || ''} ${member.second_last_name || ''} ${member.first_name || ''} ${member.middle_name || ''}`.replace(/\s+/g, ' ').trim();
    };

    const getMemberShortName = (member: Member | undefined) => {
        if (!member) return '??';
        return `${member.first_name || ''} ${member.last_name || ''}`.trim();
    };

    const getMemberInitials = (member: Member | undefined) => {
        if (!member) return '??';
        return `${(member.last_name || '?')[0]}${(member.first_name || '?')[0]}`.toUpperCase();
    };

    const getTypeLabel = (type: string) => {
        const labels: Record<string, string> = {
            'monthly': 'Aporte', 'fee': 'Aporte', 'Aporte': 'Aporte', 'Cuota': 'Aporte',
            'agasajo': 'Agasajo', 'Agasajo': 'Agasajo',
            'adminFee': 'Gestión', 'admin': 'Gestión', 'Gestión': 'Gestión',
            'loan_payment': 'Préstamo',
            'loan_capital': 'Capital Préstamo', 'loan_interest': 'Interés Préstamo',
            'extra_activity': 'Actividad',
            'fine': 'Multa',
        };
        return labels[type] || type;
    };

    const getTypeSortOrder = (type: string): number => {
        const label = getTypeLabel(type);
        const order: Record<string, number> = { 'Agasajo': 0, 'Aporte': 1, 'Gestión': 2, 'Préstamo': 3, 'Multa': 4 };
        return order[label] ?? 4;
    };

    const formatPeriodLabel = (period: string) => {
        const [year, month] = period.split('-');
        const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        return `${months[parseInt(month) - 1]} ${year}`;
    };

    // === Members sorted by last name ===
    const sortedMembers = useMemo(() => {
        const normalize = (s: string | undefined) => (s || '').trim().toLowerCase();
        return [...members].sort((a, b) => {
            const keyA = `${normalize(a.last_name)}|${normalize(a.second_last_name)}|${normalize(a.first_name)}`;
            const keyB = `${normalize(b.last_name)}|${normalize(b.second_last_name)}|${normalize(b.first_name)}`;
            if (keyA < keyB) return -1;
            if (keyA > keyB) return 1;
            return 0;
        });
    }, [members]);

    // === Family info ===
    const getFamilyInfo = (member: Member) => {
        const isHead = members.some(m => m.family_head_id === member.id);
        const dependents = members.filter(m => m.family_head_id === member.id);
        const head = member.family_head_id ? members.find(m => m.id === member.family_head_id) : null;
        const hasFamily = isHead || !!member.family_head_id;
        return { isHead, dependents, head, hasFamily };
    };

    const getFamilyMembers = (memberId: string): Member[] => {
        const member = members.find(m => m.id === memberId);
        if (!member) return [];
        const { isHead, dependents, head } = getFamilyInfo(member);
        if (isHead) return [member, ...dependents];
        if (head) {
            const allDependents = members.filter(m => m.family_head_id === head.id);
            return [head, ...allDependents];
        }
        return [member];
    };

    // === Get charges grouped by period with agasajo carry-forward ===
    const getChargesByPeriod = (memberIds: string[]) => {
        const pendingFees = fees.filter(f =>
            memberIds.includes(f.user_id) && f.status !== 'paid'
        );

        // Separamos los valores que se presentan como un saldo móvil del mes actual.
        // El capital de un socio suspendido no debe seguir apareciendo como una cuota
        // de agosto/julio: su origen se conserva para auditoría, pero Caja lo cobra
        // como "Regularización" en el mes que se está trabajando.
        const regularCharges: Fee[] = [];
        const agasajoCharges: Fee[] = [];
        const consolidatedCapitalCharges: Fee[] = [];
        const suspendedCapitalCharges: Fee[] = [];

        pendingFees.forEach(fee => {
            const owner = members.find(m => m.id === fee.user_id);
            if (fee.type === 'agasajo' || fee.type === 'Agasajo') {
                agasajoCharges.push(fee);
            } else if (fee.type === 'loan_capital' && owner?.status === 'suspended') {
                suspendedCapitalCharges.push(fee);
            } else if (fee.type === 'loan_capital' && fee.notes?.includes('Capital consolidado')) {
                consolidatedCapitalCharges.push(fee);
            } else {
                regularCharges.push(fee);
            }
        });

        // Build grouped charges by period
        const grouped: Record<string, { fee: Fee; member: Member | undefined; pending: number; fine: number; totalWithFine: number; }[]> = {};

        const addChargeToGroup = (fee: Fee, period: string, precalculatedFine?: number) => {
            if (!grouped[period]) grouped[period] = [];
            // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
            // finalizeSource en charges.service.ts) -- restar fine_amount evita mostrar de
            // menos en un cargo tocado por una liquidación.
            const pending = Number(fee.amount) - (Number(fee.paid_amount || 0) - Number(fee.fine_amount || 0));
            let fine = precalculatedFine !== undefined ? precalculatedFine : 0;
            if (precalculatedFine === undefined && checkOverdue(fee, currentTime) && fee.type !== 'adminFee') {
                const fineBase = getFineBaseAmount(fee);
                fine = calculateFine(fineBase, new Date(fee.due_date), fee.type, groupConfig, currentTime);
            }
            grouped[period].push({
                fee,
                member: members.find(m => m.id === fee.user_id),
                pending,
                fine,
                totalWithFine: pending + fine,
            });
        };

        // Add regular charges to their native periods
        regularCharges.forEach(fee => addChargeToGroup(fee, fee.period));

        // Agasajo carry-forward logic — matching moving debt methodology
        const periodAgasajoMap: Record<string, Record<string, Fee[]>> = {};

        agasajoCharges.forEach(fee => {
            const currentTimeMonthKey = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;
            let targetPeriod: string | null = null;

            if (fee.period <= currentTimeMonthKey) {
                if (currentPeriod === currentTimeMonthKey) {
                    targetPeriod = currentPeriod;
                }
            } else {
                targetPeriod = fee.period;
            }

            if (targetPeriod) {
                if (!periodAgasajoMap[targetPeriod]) periodAgasajoMap[targetPeriod] = {};
                if (!periodAgasajoMap[targetPeriod][fee.user_id]) periodAgasajoMap[targetPeriod][fee.user_id] = [];
                periodAgasajoMap[targetPeriod][fee.user_id].push(fee);
            }
        });

        // Add aggregated agasajos
        Object.entries(periodAgasajoMap).forEach(([period, userMap]) => {
            Object.entries(userMap).forEach(([userId, userFees]) => {
                if (userFees.length === 1) {
                    addChargeToGroup(userFees[0], period);
                } else if (userFees.length > 1) {
                    const totalAmount = userFees.reduce((sum, f) => sum + Number(f.amount), 0);
                    const totalPaid = userFees.reduce((sum, f) => sum + Number(f.paid_amount || 0), 0);

                    let totalFine = 0;
                    userFees.forEach(f => {
                        if (checkOverdue(f, currentTime)) {
                            const fineBase = getFineBaseAmount(f);
                            totalFine += calculateFine(fineBase, new Date(f.due_date), f.type, groupConfig, currentTime);
                        }
                    });

                    // Create virtual fee
                    const virtualFee: Fee = {
                        ...userFees[0],
                        id: `sum-agasajo|${userId}|${period}`,
                        amount: totalAmount,
                        paid_amount: totalPaid,
                        notes: `Acumulado de ${userFees.length} Agasajos`
                    } as any;
                    addChargeToGroup(virtualFee, period, totalFine);
                }
            });
        });

        // Regularización de suspendidos: agrupamos TODO el capital pendiente de cada
        // socio en una única fila del mes actual. No se crean cargos ni se cambia el
        // período de los cargos originales; al confirmar, la asignación se reparte
        // internamente contra esos cargos desde el más antiguo.
        const suspendedCapitalByUser: Record<string, Fee[]> = {};
        suspendedCapitalCharges.forEach(fee => {
            if (!suspendedCapitalByUser[fee.user_id]) suspendedCapitalByUser[fee.user_id] = [];
            suspendedCapitalByUser[fee.user_id].push(fee);
        });
        Object.entries(suspendedCapitalByUser).forEach(([userId, userFees]) => {
            const totalPending = r2(userFees.reduce((sum, fee) =>
                sum + Number(fee.amount) - (Number(fee.paid_amount || 0) - Number(fee.fine_amount || 0)), 0));
            if (totalPending <= 0) return;

            const monthsIncludingCurrent = Math.max(1, 12 - currentTime.getMonth());
            const monthlyMinimum = r2(totalPending / monthsIncludingCurrent);
            const virtualFee: Fee = {
                ...userFees[0],
                id: `sum-suspended-capital|${userId}|${currentPeriod}`,
                amount: totalPending.toFixed(2),
                paid_amount: '0',
                fine_amount: '0',
                period: currentPeriod,
                status: 'pending',
                notes: 'Regularización de capital suspendido',
                // Metadato exclusivo de presentación; nunca se envía al backend como cargo.
                regularizationMinimum: monthlyMinimum,
            } as Fee;
            addChargeToGroup(virtualFee, currentPeriod, 0);
        });

        // Capital consolidado (Panel de Suspensión, Fase 2): mismo arrastre que
        // agasajo -- si su período ya pasó, se muestra bajo el mes actual en vez de
        // quedar "perdido" en un mes viejo; nunca genera multa (checkOverdue ya
        // excluye loan_capital de raíz, así que el fine calculado en
        // addChargeToGroup siempre da 0 para estos).
        const periodConsolidatedCapitalMap: Record<string, Record<string, Fee[]>> = {};

        consolidatedCapitalCharges.forEach(fee => {
            const currentTimeMonthKey = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;
            let targetPeriod: string | null = null;

            if (fee.period <= currentTimeMonthKey) {
                if (currentPeriod === currentTimeMonthKey) {
                    targetPeriod = currentPeriod;
                }
            } else {
                targetPeriod = fee.period;
            }

            if (targetPeriod) {
                if (!periodConsolidatedCapitalMap[targetPeriod]) periodConsolidatedCapitalMap[targetPeriod] = {};
                if (!periodConsolidatedCapitalMap[targetPeriod][fee.user_id]) periodConsolidatedCapitalMap[targetPeriod][fee.user_id] = [];
                periodConsolidatedCapitalMap[targetPeriod][fee.user_id].push(fee);
            }
        });

        Object.entries(periodConsolidatedCapitalMap).forEach(([period, userMap]) => {
            Object.entries(userMap).forEach(([userId, userFees]) => {
                if (userFees.length === 1) {
                    addChargeToGroup(userFees[0], period);
                } else if (userFees.length > 1) {
                    // Un socio con más de un préstamo consolidado en el mismo mes de
                    // arrastre: se suman en una sola fila, igual que agasajo.
                    const totalAmount = userFees.reduce((sum, f) => sum + Number(f.amount), 0);
                    const totalPaid = userFees.reduce((sum, f) => sum + Number(f.paid_amount || 0), 0);
                    const virtualFee: Fee = {
                        ...userFees[0],
                        id: `sum-loan_capital|${userId}|${period}`,
                        amount: totalAmount,
                        paid_amount: totalPaid,
                        notes: `Capital consolidado de ${userFees.length} préstamos`,
                    } as any;
                    addChargeToGroup(virtualFee, period, 0);
                }
            });
        });

        // Sort charges within each period by type then member name
        Object.keys(grouped).forEach(period => {
            grouped[period].sort((a, b) => {
                const typeA = getTypeSortOrder(a.fee.type);
                const typeB = getTypeSortOrder(b.fee.type);
                if (typeA !== typeB) return typeA - typeB;
                const nameA = getMemberShortName(a.member).toLowerCase();
                const nameB = getMemberShortName(b.member).toLowerCase();
                if (nameA < nameB) return -1;
                if (nameA > nameB) return 1;
                return 0;
            });
        });

        return Object.keys(grouped)
            .sort()
            .map(period => ({
                period,
                charges: grouped[period],
                total: grouped[period].reduce((sum, c) => sum + c.totalWithFine, 0),
            }));
    };

    // === Search filter ===
    const filteredMembers = useMemo(() => {
        if (!searchQuery) return sortedMembers;
        const q = searchQuery.toLowerCase();
        return sortedMembers.filter(m => getMemberFullName(m).toLowerCase().includes(q));
    }, [sortedMembers, searchQuery]);

    // === Selected member data ===
    const selectedData = useMemo(() => {
        if (!selectedMemberId) return null;
        const familyMembers = getFamilyMembers(selectedMemberId);
        const memberIds = familyMembers.map(m => m.id);
        const periodGroups = getChargesByPeriod(memberIds);
        return { familyMembers, periodGroups };
    }, [selectedMemberId, fees, members, currentTime, currentPeriod]);

    // === Auto-expand ===
    useMemo(() => {
        if (!selectedData) return;
        const autoExpand = new Set<string>();
        selectedData.periodGroups.forEach(pg => {
            if (pg.period <= currentPeriod) autoExpand.add(pg.period);
        });
        setExpandedPeriods(autoExpand);
        setAllocations({});
        setEditingFeeId(null);
    }, [selectedMemberId, selectedData?.periodGroups.length]);

    // === Allocation tracking ===
    const totalAllocated = useMemo(() => {
        return Object.values(allocations).reduce((sum, a) => sum + a.amount, 0);
    }, [allocations]);

    const remaining = r2(paymentBudget - totalAllocated);

    const toggleAllocation = useCallback((feeId: string, maxAmount: number) => {
        setAllocations(prev => {
            const next = { ...prev };
            if (next[feeId]) {
                delete next[feeId];
            } else {
                const currentAllocated = Object.values(next).reduce((sum, a) => sum + a.amount, 0);
                const available = paymentBudget - currentAllocated;
                const toPay = Math.min(maxAmount, Math.max(0, available));
                next[feeId] = { feeId, amount: toPay, maxAmount };
            }
            return next;
        });
        setEditingFeeId(null);
    }, [paymentBudget]);

    const startEdit = (feeId: string) => {
        setEditingFeeId(feeId);
        setEditAmount(allocations[feeId]?.amount.toFixed(2) || '0.00');
    };

    const confirmEdit = (feeId: string) => {
        const val = parseFloat(editAmount);
        if (!isNaN(val) && val >= 0) {
            setAllocations(prev => {
                const alloc = prev[feeId];
                if (!alloc) return prev;
                const otherAllocated = Object.entries(prev)
                    .filter(([k]) => k !== feeId)
                    .reduce((sum, [, a]) => sum + a.amount, 0);
                const maxBudget = paymentBudget - otherAllocated;
                const clamped = Math.min(val, alloc.maxAmount, Math.max(0, maxBudget));
                return { ...prev, [feeId]: { ...alloc, amount: clamped } };
            });
        }
        setEditingFeeId(null);
    };

    const togglePeriod = (period: string) => {
        setExpandedPeriods(prev => {
            const next = new Set(prev);
            if (next.has(period)) next.delete(period);
            else next.add(period);
            return next;
        });
    };

    const handleClose = () => {
        setSearchQuery('');
        setSelectedMemberId(null);
        setExpandedPeriods(new Set());
        setAllocations({});
        setEditingFeeId(null);
        setReceiptData(null);
        setManualAmount('');
        setReceiptImage(null);
        setIntakeId(null);
        setPendingReceipts([]);
        setActiveIntakeId(null);
        setShowReceiptModal(false);
        onClose();
    };

    if (!isOpen) return null;

    return (
        <>
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-0 backdrop-blur-sm sm:p-4" onClick={handleClose}>
            <div
                className="flex h-dvh w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-3xl"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="border-b border-slate-100 bg-gradient-to-r from-emerald-50 to-white p-4 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex min-w-0 items-center gap-3">
                            {selectedMemberId && (
                                <button
                                    onClick={() => { setSelectedMemberId(null); setEditingFeeId(null); clearActiveReceipt(); setPendingReceipts([]); }}
                                    className="p-2 hover:bg-white rounded-lg transition-colors"
                                >
                                    <ArrowLeft className="w-5 h-5 text-slate-500" />
                                </button>
                            )}
                            <h2 className="text-lg font-black text-slate-900 sm:text-xl">
                                {selectedMemberId ? 'Deudas Pendientes' : 'Seleccionar Miembro'}
                            </h2>
                        </div>
                        <button onClick={handleClose} className="p-2 hover:bg-white rounded-xl transition-colors">
                            <X className="w-5 h-5 text-slate-400" />
                        </button>
                    </div>

                    {/* Comprobantes pendientes de este miembro (si hay más de uno) */}
                    {selectedMemberId && pendingReceipts.length > 1 && (
                        <div className="flex items-center gap-2 flex-wrap mb-3">
                            {pendingReceipts.map((r, idx) => {
                                const color = RECEIPT_COLORS[idx % RECEIPT_COLORS.length];
                                const isActive = r.intakeId === activeIntakeId;
                                return (
                                    <div
                                        key={r.intakeId}
                                        className={`flex items-center gap-1.5 pl-1 pr-1.5 py-1 rounded-lg border text-xs font-bold transition-all ${isActive ? `${color.bg} ${color.border} ${color.text} ring-2 ${color.ring}` : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'}`}
                                    >
                                        <button type="button" onClick={() => applyReceipt(r)} className="flex items-center gap-1.5 px-1.5 py-0.5">
                                            <span className={`w-2 h-2 rounded-full shrink-0 ${color.dot}`} />
                                            ${r.parsed.amount !== null ? r.parsed.amount.toFixed(2) : '—'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setDismissTargetIntakeId(r.intakeId)}
                                            className="opacity-50 hover:opacity-100 hover:text-rose-600 transition-opacity"
                                            title="Descartar comprobante"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {/* Receipt mini-summary */}
                    {selectedMemberId && (
                        <div className={`flex flex-wrap items-center gap-3 rounded-xl border bg-white px-3 py-3 sm:gap-4 sm:px-5 ${activeReceiptColor ? activeReceiptColor.border : 'border-emerald-100'}`}>
                            {isLoadingPendingReceipt ? (
                                <div className="flex items-center gap-2 text-slate-400 text-sm font-bold py-1">
                                    <Loader2 className="w-4 h-4 animate-spin" /> Buscando comprobante de WhatsApp...
                                </div>
                            ) : receiptData ? (
                                <>
                                    {receiptImage && (
                                        <button
                                            type="button"
                                            onClick={() => setShowImageLightbox(true)}
                                            className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200 shrink-0 group/thumb"
                                            title="Ver comprobante completo"
                                        >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={receiptImage} alt="Comprobante" className="w-full h-full object-cover" />
                                            <div className="absolute inset-0 bg-black/0 group-hover/thumb:bg-black/40 flex items-center justify-center transition-all">
                                                <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover/thumb:opacity-100 transition-opacity" />
                                            </div>
                                        </button>
                                    )}
                                    <div className="min-w-0">
                                        <span className="text-xs text-slate-400 font-bold">Comprobante</span>
                                        <p className="break-all text-base font-black text-slate-800">{receiptData.transactionId || '—'}</p>
                                    </div>
                                    <div className="w-px h-10 bg-slate-100" />
                                    <div>
                                        <span className="text-xs text-slate-400 font-bold">Monto</span>
                                        {receiptData.amount !== undefined ? (
                                            <p className="text-emerald-700 font-black text-base">${receiptData.amount.toFixed(2)}</p>
                                        ) : (
                                            <div className="relative mt-0.5 w-24">
                                                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-bold">$</span>
                                                <input
                                                    type="number"
                                                    value={manualAmount}
                                                    onChange={(event) => {
                                                        setManualAmount(event.target.value);
                                                        setAllocations({});
                                                    }}
                                                    min="0.01"
                                                    step="0.01"
                                                    inputMode="decimal"
                                                    placeholder="0.00"
                                                    aria-label="Monto del comprobante"
                                                    className="w-full rounded-lg border border-amber-300 bg-amber-50 py-1 pl-6 pr-2 text-sm font-black text-slate-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/15"
                                                />
                                            </div>
                                        )}
                                    </div>
                                    <div className="w-px h-10 bg-slate-100" />
                                    <div className="flex-1 min-w-0">
                                        <span className="text-xs text-slate-400 font-bold">Origen</span>
                                        <p className="text-slate-700 font-bold text-base truncate">{receiptData.originName || '—'}</p>
                                    </div>
                                    {intakeId && (
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <div className="flex items-center gap-1 text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full text-xs font-bold">
                                                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setDismissTargetIntakeId(intakeId)}
                                                className="p-1.5 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-full transition-colors"
                                                title="Descartar comprobante"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    )}
                                </>
                            ) : (
                                <div className="flex w-full flex-wrap items-end justify-between gap-3">
                                    <label className="flex-1 min-w-0">
                                        <span className="block text-xs text-slate-500 font-bold mb-1">Monto recibido</span>
                                        <div className="relative max-w-48">
                                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">$</span>
                                            <input
                                                type="number"
                                                value={manualAmount}
                                                onChange={(event) => {
                                                    setManualAmount(event.target.value);
                                                    setAllocations({});
                                                    setEditingFeeId(null);
                                                }}
                                                min="0.01"
                                                step="0.01"
                                                inputMode="decimal"
                                                placeholder="0.00"
                                                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-7 pr-3 text-sm font-black text-slate-800 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/15"
                                            />
                                        </div>
                                        <span className="block text-[11px] text-slate-400 font-medium mt-1">Ingresa el valor antes de seleccionar los cargos.</span>
                                    </label>
                                    <button
                                        onClick={() => setShowReceiptModal(true)}
                                        className="flex items-center gap-2 px-4 py-2 bg-slate-800 text-white text-xs font-bold rounded-xl hover:bg-slate-900 transition-colors shrink-0"
                                    >
                                        <Upload className="w-3.5 h-3.5" /> Subir comprobante
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {selectedMemberId && receiptDateWarning && (
                        <div className="flex items-center gap-2 mt-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-700 text-xs font-bold">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            {receiptDateWarning}
                        </div>
                    )}
                    {selectedMemberId && activeFamilyBreakdown && (
                        <section aria-label="Distribución familiar sugerida" className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
                            <div className="mb-3 flex items-start justify-between gap-3">
                                <div>
                                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">Propuesta familiar · cargos actuales</p>
                                    <p className="mt-0.5 text-xs text-slate-600">El excedente no se adelanta a meses futuros del remitente.</p>
                                </div>
                                <Users className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                {([
                                    ['Remitente hoy', activeFamilyBreakdown.leaderCurrent, 'text-slate-900'],
                                    ['Familia hoy', activeFamilyBreakdown.familyCurrent, 'text-emerald-700'],
                                    ['Sin asignar', activeFamilyBreakdown.unassigned, activeFamilyBreakdown.unassigned > 0 ? 'text-amber-700' : 'text-slate-500'],
                                ] as const).map(([label, value, tone]) => (
                                    <div key={label} className="flex items-baseline justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:block">
                                        <span className="text-[11px] font-bold text-slate-500">{label}</span>
                                        <span className={`block font-black tabular-nums ${tone}`}>${value.toFixed(2)}</span>
                                    </div>
                                ))}
                            </div>
                            {activeFamilyBreakdown.unassigned > 0 && (
                                <p className="mt-2 text-xs font-semibold text-amber-800">La porción familiar no tiene una asignación única. Revisa los cargos antes de registrar el pago.</p>
                            )}
                        </section>
                    )}
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto">
                    {!selectedMemberId ? (
                        /* === ALL MEMBERS LIST === */
                        <div>
                            <div className="p-5 border-b border-slate-50">
                                <div className="relative">
                                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-300" />
                                    <input
                                        type="text"
                                        placeholder="Buscar miembro..."
                                        value={searchQuery}
                                        onChange={e => setSearchQuery(e.target.value)}
                                        className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-base font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-300 placeholder:text-slate-300"
                                    />
                                </div>
                            </div>

                            <div className="divide-y divide-slate-50">
                                {filteredMembers.map(member => {
                                    const { hasFamily, dependents, head } = getFamilyInfo(member);
                                    return (
                                        <button
                                            key={member.id}
                                            onClick={() => { setSelectedMemberId(member.id); clearActiveReceipt(); loadPendingReceipts(member.id); }}
                                            className="w-full px-6 py-4 flex items-center gap-4 hover:bg-emerald-50/40 transition-all text-left group"
                                        >
                                            <div className="relative flex-shrink-0">
                                                <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-sm font-black text-slate-500 group-hover:bg-emerald-100 group-hover:text-emerald-700 transition-colors">
                                                    {getMemberInitials(member)}
                                                </div>
                                                {hasFamily && (
                                                    <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-blue-500 rounded-full flex items-center justify-center">
                                                        <Users className="w-2.5 h-2.5 text-white" />
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-base font-bold text-slate-800 truncate">
                                                    {getMemberFullName(member)}
                                                </p>
                                                {hasFamily && (
                                                    <p className="text-xs text-blue-500 font-bold mt-0.5">
                                                        {dependents.length > 0
                                                            ? `👑 Cabeza · ${dependents.length} vinculado${dependents.length > 1 ? 's' : ''}`
                                                            : `👤 Vinculado a ${getMemberShortName(head ?? undefined)}`
                                                        }
                                                    </p>
                                                )}
                                            </div>
                                            <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-emerald-500 transition-colors flex-shrink-0" />
                                        </button>
                                    );
                                })}
                                {filteredMembers.length === 0 && (
                                    <div className="py-16 text-center">
                                        <p className="text-base text-slate-400 font-medium">No se encontraron miembros</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    ) : selectedData && (
                        /* === CHARGES DETAIL VIEW === */
                        <div className="p-5 space-y-4">
                            {/* Family group */}
                            {selectedData.familyMembers.length > 1 && (
                                <div className="bg-blue-50 border border-blue-100 rounded-xl px-5 py-4">
                                    <p className="text-xs font-black text-blue-400 uppercase tracking-widest mb-2.5">Grupo Familiar</p>
                                    <div className="flex flex-wrap gap-2">
                                        {selectedData.familyMembers.map(m => (
                                            <div key={m.id} className="flex items-center gap-2 bg-white rounded-lg px-3 py-1.5 border border-blue-100">
                                                <div className="w-6 h-6 rounded bg-blue-100 flex items-center justify-center text-[9px] font-black text-blue-600">
                                                    {getMemberInitials(m)}
                                                </div>
                                                <span className="text-sm font-bold text-blue-800">{getMemberShortName(m)}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Allocation tracker */}
                            {Object.keys(allocations).length > 0 && (
                                <div className="bg-slate-50 border border-slate-200 rounded-xl px-5 py-3">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Distribución del Capital</span>
                                        <span className="text-[10px] font-bold text-slate-400">
                                            {Object.keys(allocations).length} cargo{Object.keys(allocations).length > 1 ? 's' : ''}
                                        </span>
                                    </div>
                                    <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mb-2">
                                        <div
                                            className={`h-full rounded-full transition-all duration-300 ${totalAllocated > paymentBudget ? 'bg-rose-400' : 'bg-emerald-500'}`}
                                            style={{ width: `${paymentBudget > 0 ? Math.min(100, (totalAllocated / paymentBudget) * 100) : 0}%` }}
                                        />
                                    </div>
                                    <div className="flex justify-between text-xs">
                                        <div>
                                            <span className="text-slate-400 font-medium">Asignado: </span>
                                            <span className="text-slate-700 font-black">${totalAllocated.toFixed(2)}</span>
                                        </div>
                                        <div>
                                            <span className="text-slate-400 font-medium">Restante: </span>
                                            <span className={`font-black ${remaining > 0 ? 'text-emerald-600' : remaining === 0 ? 'text-slate-500' : 'text-rose-500'}`}>
                                                ${remaining.toFixed(2)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Collapsible month sections */}
                            {selectedData.periodGroups.map(({ period, charges, total }) => {
                                const isExpanded = expandedPeriods.has(period);
                                const isCurrent = period === currentPeriod;
                                const isPast = period < currentPeriod;
                                const periodAllocated = charges.reduce((sum, c) => sum + (allocations[c.fee.id]?.amount || 0), 0);
                                const regularizationMinimum = charges.reduce((sum, c) =>
                                    sum + Number((c.fee as any).regularizationMinimum || 0), 0);

                                return (
                                    <div key={period} className="border border-slate-200 rounded-xl overflow-hidden">
                                        <button
                                            onClick={() => togglePeriod(period)}
                                            className={`w-full px-5 py-3.5 flex items-center justify-between transition-colors ${isExpanded ? 'bg-slate-50' : 'bg-white hover:bg-slate-50'}`}
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${isExpanded ? '' : '-rotate-90'}`} />
                                                <Calendar className="w-4 h-4 text-slate-400" />
                                                <span className="text-base font-bold text-slate-700">{formatPeriodLabel(period)}</span>
                                                {isCurrent && <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-black">ACTUAL</span>}
                                                {isPast && <span className="text-[10px] bg-rose-100 text-rose-600 px-2 py-0.5 rounded-full font-black">VENCIDO</span>}
                                                {regularizationMinimum > 0 && (
                                                    <span className="text-[10px] bg-violet-100 text-violet-700 px-2 py-0.5 rounded-full font-black">
                                                        MÍNIMO ${regularizationMinimum.toFixed(2)}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2">
                                                {periodAllocated > 0 && (
                                                    <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">-${periodAllocated.toFixed(2)}</span>
                                                )}
                                                <span className="text-base font-black text-slate-700">${total.toFixed(2)}</span>
                                            </div>
                                        </button>

                                        {isExpanded && (
                                            <div className="border-t border-slate-100 divide-y divide-slate-50">
                                                {charges.map((charge) => {
                                                    const isSelected = !!allocations[charge.fee.id];
                                                    const isEditing = editingFeeId === charge.fee.id;
                                                    const allocAmount = allocations[charge.fee.id]?.amount || 0;
                                                    const canSelect = isSelected || remaining > 0;
                                                    const isSuspendedRegularization = charge.fee.id.startsWith('sum-suspended-capital|');

                                                    return (
                                                        <div
                                                            key={charge.fee.id}
                                                            className={`px-5 py-3 flex items-center gap-3 transition-all ${isSelected ? 'bg-emerald-50/60 cursor-pointer' : !canSelect ? 'opacity-40 cursor-not-allowed' : 'hover:bg-slate-50/80 cursor-pointer'}`}
                                                        >
                                                            <button
                                                                onClick={() => { if (!canSelect) return; toggleAllocation(charge.fee.id, charge.totalWithFine); }}
                                                                disabled={!canSelect}
                                                                className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center flex-shrink-0 transition-all ${isSelected
                                                                    ? 'bg-emerald-500 border-emerald-500'
                                                                    : !canSelect ? 'border-slate-200 bg-slate-100 cursor-not-allowed' : 'border-slate-200 hover:border-emerald-300'
                                                                    }`}
                                                            >
                                                                {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                                                            </button>

                                                            <div className="flex-1 min-w-0" onClick={() => { if (!canSelect) return; toggleAllocation(charge.fee.id, charge.totalWithFine); }}>
                                                                <div className="flex items-center gap-2.5">
                                                                    <span className="text-sm font-bold text-slate-700">{isSuspendedRegularization ? 'Regularización de capital' : getTypeLabel(charge.fee.type)}</span>
                                                                    {selectedData.familyMembers.length > 1 && (
                                                                        <span className="text-[10px] bg-slate-100 text-slate-500 px-2 py-0.5 rounded font-bold truncate">
                                                                            {getMemberShortName(charge.member)}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {isSuspendedRegularization && (
                                                                    <p className="text-xs font-bold text-violet-600 mt-0.5">
                                                                        Depósito mínimo del mes: ${Number((charge.fee as any).regularizationMinimum || 0).toFixed(2)}
                                                                    </p>
                                                                )}
                                                                {charge.fine > 0 && (
                                                                    <p className="text-xs font-bold text-rose-500 mt-0.5">+${charge.fine.toFixed(2)} multa</p>
                                                                )}
                                                            </div>

                                                            <div className="text-right flex-shrink-0 flex items-center gap-2">
                                                                {isSelected && !isEditing ? (
                                                                    <>
                                                                        <div>
                                                                            <p className={`text-sm font-black ${allocAmount < charge.totalWithFine ? 'text-amber-600' : 'text-emerald-600'}`}>
                                                                                ${allocAmount.toFixed(2)}
                                                                            </p>
                                                                            {allocAmount < charge.totalWithFine && (
                                                                                <p className="text-[10px] text-slate-400 font-medium line-through">${charge.totalWithFine.toFixed(2)}</p>
                                                                            )}
                                                                        </div>
                                                                        <button
                                                                            onClick={(e) => { e.stopPropagation(); startEdit(charge.fee.id); }}
                                                                            className="p-1.5 hover:bg-emerald-100 rounded-lg transition-colors"
                                                                            title="Editar monto"
                                                                        >
                                                                            <Pencil className="w-3.5 h-3.5 text-emerald-600" />
                                                                        </button>
                                                                    </>
                                                                ) : isEditing ? (
                                                                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                                                        <span className="text-sm font-bold text-slate-400">$</span>
                                                                        <input
                                                                            type="number"
                                                                            value={editAmount}
                                                                            onChange={e => setEditAmount(e.target.value)}
                                                                            onKeyDown={e => { if (e.key === 'Enter') confirmEdit(charge.fee.id); if (e.key === 'Escape') setEditingFeeId(null); }}
                                                                            className="w-20 px-2 py-1 text-sm font-bold text-right border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                                                                            autoFocus
                                                                            min="0"
                                                                            max={charge.totalWithFine}
                                                                            step="0.01"
                                                                        />
                                                                        <button
                                                                            onClick={() => confirmEdit(charge.fee.id)}
                                                                            className="p-1.5 bg-emerald-500 hover:bg-emerald-600 rounded-lg transition-colors"
                                                                        >
                                                                            <Check className="w-3.5 h-3.5 text-white" />
                                                                        </button>
                                                                    </div>
                                                                ) : (
                                                                    <div>
                                                                        <p className="text-sm font-black text-slate-800">${charge.pending.toFixed(2)}</p>
                                                                        {charge.fine > 0 && (
                                                                            <p className="text-[10px] text-rose-500 font-bold">+${charge.fine.toFixed(2)}</p>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            {/* No charges */}
                            {selectedData.periodGroups.length === 0 && (
                                <div className="py-16 text-center">
                                    <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
                                    <p className="text-base font-bold text-slate-600">Sin deudas pendientes</p>
                                    <p className="text-sm text-slate-400 font-medium mt-1">Este miembro está al día</p>
                                </div>
                            )}

                            {/* Grand total */}
                            {selectedData.periodGroups.length > 0 && (() => {
                                const grandTotal = selectedData.periodGroups.reduce((sum, pg) => sum + pg.total, 0);
                                return (
                                    <div className="bg-slate-800 rounded-xl px-6 py-4 flex items-center justify-between">
                                        <p className="text-sm text-slate-400 font-bold uppercase tracking-widest">Deuda Total</p>
                                        <p className="text-2xl font-black text-white">${grandTotal.toFixed(2)}</p>
                                    </div>
                                );
                            })()}
                        </div>
                    )}
                </div>

                {/* Footer */}
                {selectedMemberId && selectedData && Object.keys(allocations).length > 0 && (
                    <div className="p-6 border-t border-slate-100 bg-slate-50/50">
                        <button
                            onClick={async () => {
                                if (!groupId) {
                                    toast.error('Error de configuración: falta ID del grupo');
                                    return;
                                }
                                setIsSubmitting(true);
                                try {
                                    const regularizationChargeIds = new Set<string>();
                                    const chargeItems = Object.values(allocations).flatMap(alloc => {
                                        if (alloc.feeId.startsWith('sum-agasajo|') || alloc.feeId.startsWith('sum-loan_capital|') || alloc.feeId.startsWith('sum-suspended-capital|')) {
                                            const [kind, userId, displayPeriod] = alloc.feeId.split('|');
                                            const isAgasajo = kind === 'sum-agasajo';
                                            const isSuspendedRegularization = kind === 'sum-suspended-capital';
                                            const currentMonth = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;
                                            const underlying = fees.filter(f => {
                                                const matchesType = isAgasajo
                                                    ? (f.type === 'agasajo' || f.type === 'Agasajo')
                                                    : f.type === 'loan_capital';
                                                const appearsInDisplayPeriod = isSuspendedRegularization
                                                    ? true
                                                    : (f.period === displayPeriod || (displayPeriod === currentPeriod && displayPeriod === currentMonth && f.period <= currentMonth));
                                                return f.user_id === userId && matchesType && f.status !== 'paid' && appearsInDisplayPeriod;
                                            }).sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());

                                            const distributed = distributeVirtualAllocation(
                                                alloc.amount,
                                                underlying.map(f => {
                                                    const pendingBase = Number(f.amount) - (Number(f.paid_amount || 0) - Number(f.fine_amount || 0));
                                                    const fine = isAgasajo
                                                        ? calculateFine(getFineBaseAmount(f), new Date(f.due_date), f.type, groupConfig, currentTime)
                                                        : 0;
                                                    return { id: f.id, pendingBase, fine };
                                                }),
                                            );
                                            if (isSuspendedRegularization) distributed.forEach(item => regularizationChargeIds.add(item.id));
                                            return distributed;
                                        }

                                        const originalFee = fees.find(f => f.id === alloc.feeId);
                                        const liveFine = (originalFee?.type !== 'adminFee' && originalFee?.type !== 'loan_capital')
                                            ? calculateFine(
                                                getFineBaseAmount(originalFee || { amount: 0, type: 'fee' } as any),
                                                new Date(originalFee?.due_date || new Date()),
                                                originalFee?.type || 'fee',
                                                groupConfig,
                                                currentTime
                                            )
                                            : 0;
                                        const pendingBase = originalFee
                                            ? Number(originalFee.amount) - (Number(originalFee.paid_amount || 0) - Number(originalFee.fine_amount || 0))
                                            : alloc.amount;
                                        const maxPayable = Math.max(0, pendingBase) + Math.max(0, liveFine);
                                        const finalAmount = Math.min(alloc.amount, maxPayable);
                                        const fine = Math.max(0, Math.min(liveFine, finalAmount - Math.max(0, pendingBase)));
                                        return [{ id: alloc.feeId, amount: finalAmount, fine }];
                                    });
                                    const payload = {
                                        charges: chargeItems,
                                        voucherUrl: null, // Stop sending the base64 image
                                        notes: JSON.stringify({
                                            recordedAt: currentTime.toISOString(),
                                            method: 'manual_allocation',
                                            regularizationPeriod: regularizationChargeIds.size > 0 ? currentPeriod : undefined,
                                            regularizationChargeIds: Array.from(regularizationChargeIds),
                                        }),
                                        paidAt: currentTime.toISOString(),
                                        // OCR Fields
                                        transactionId: receiptData?.transactionId,
                                        originName: receiptData?.originName,
                                        originAccount: receiptData?.originAccount,
                                        destinationName: receiptData?.destinationName,
                                        destinationAccount: receiptData?.destinationAccount,
                                        bankName: receiptData?.bankName,
                                        rawText: null,
                                        groupId: groupId,
                                        intakeId: intakeId ?? undefined,
                                        receiptDate: receiptData?.date || undefined
                                    };

                                    const res = await fetch('/api/admin/charges/batch-pay', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify(payload)
                                    });

                                    if (!res.ok) {
                                        const data = await res.json().catch(() => null);
                                        const fallback = res.status === 409
                                            ? 'Este comprobante ya fue registrado anteriormente.'
                                            : 'No se pudo procesar el pago.';
                                        throw new Error(Array.isArray(data?.message) ? data.message.join(' ') : (data?.message || fallback));
                                    }

                                    // Si el pago venía de un comprobante de WhatsApp (intakeId), puede que
                                    // el mismo miembro tenga OTRO comprobante todavía sin resolver -- se
                                    // vuelve a pedir la lista al backend (no se reusa lo que ya teníamos en
                                    // memoria) para que su asignación propuesta se recalcule contra los
                                    // cargos recién actualizados, en vez de arriesgarse a ofrecer pagar dos
                                    // veces el mismo cargo.
                                    const remaining = intakeId && selectedMemberId
                                        ? await loadPendingReceipts(selectedMemberId)
                                        : [];

                                    if (remaining.length > 0) {
                                        toast.success(`Pago registrado. Queda${remaining.length > 1 ? 'n' : ''} ${remaining.length} comprobante${remaining.length > 1 ? 's' : ''} más por revisar de este miembro.`);
                                        if (onPaymentComplete) onPaymentComplete(true);
                                    } else {
                                        toast.success('Pago registrado exitosamente');
                                        if (onPaymentComplete) onPaymentComplete(false);
                                        handleClose();
                                    }

                                } catch (error) {
                                    console.error('Payment error:', error);
                                    toast.error(error instanceof Error ? error.message : 'Error al registrar el pago');
                                } finally {
                                    setIsSubmitting(false);
                                }
                            }}
                            disabled={totalAllocated <= 0 || isSubmitting}
                            className="w-full py-4 bg-emerald-600 text-white font-black uppercase tracking-widest text-base rounded-2xl hover:bg-emerald-700 transition-all active:scale-[0.98] shadow-lg shadow-emerald-200 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isSubmitting ? (
                                <>
                                    <Loader2 className="w-5 h-5 animate-spin" />
                                    Procesando...
                                </>
                            ) : (
                                <>
                                    <DollarSign className="w-5 h-5" />
                                    Pagar ${totalAllocated.toFixed(2)}
                                </>
                            )}
                        </button>
                    </div>
                )}
            </div>
        </div>

        <ImageLightbox
            isOpen={showImageLightbox && !!receiptImage}
            onClose={() => setShowImageLightbox(false)}
            src={receiptImage || ''}
        />

        <ReceiptOCRModal
            isOpen={showReceiptModal}
            onClose={() => setShowReceiptModal(false)}
            onDataExtracted={(data, imageFile) => {
                setReceiptData(data);
                setManualAmount('');
                setAllocations({});
                setIntakeId(null); // subida manual, no está ligado a un comprobante de WhatsApp
                if (imageFile) {
                    const reader = new FileReader();
                    reader.onloadend = () => setReceiptImage(reader.result as string);
                    reader.readAsDataURL(imageFile);
                } else {
                    setReceiptImage(null);
                }
                setShowReceiptModal(false);
            }}
        />

        <DismissReceiptModal
            isOpen={!!dismissTargetIntakeId}
            onClose={() => setDismissTargetIntakeId(null)}
            onConfirm={handleDismissReceipt}
            submitting={dismissingReceipt}
        />
        </>
    );
}
