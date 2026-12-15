'use client';

import { useState, useMemo, useCallback, useEffect } from 'react';
import ToExtraSavingsButton from './member-payment/ToExtraSavingsButton';
import ToVoluntarySavingsButton, { showsVoluntarySavings } from './member-payment/ToVoluntarySavingsButton';
import { Search } from 'lucide-react';
import { Fee, Member } from '@/app/admin/groups/[slug]/types';
import { calculateFine, checkOverdue, computeLoanSplit } from '@/utils/financialUtils';
import { r2, chargePendingMax, capAndOverflow } from '@/lib/paymentAllocation';
import ReceiptOCRModal from './ReceiptOCRModal';
import ImageLightbox from '@/components/common/ImageLightbox';
import DismissReceiptModal from './DismissReceiptModal';
import { formatMemberName } from '@/lib/memberName';
import { RECEIPT_COLORS } from './member-payment/paymentPanelShared';
import type { ExtractedReceiptData, PendingReceiptDetail, PaymentAllocation } from './member-payment/paymentPanelShared';
import { PaymentPanelFooter } from './member-payment/PaymentPanelFooter';
import { PaymentPanelBody } from './member-payment/PaymentPanelBody';
import { PaymentPanelHeader } from './member-payment/PaymentPanelHeader';
import PayWithSavingsDialog, { PAYABLE_WITH_SAVINGS } from './member-payment/PayWithSavingsDialog';
import SavingsPaymentsList from './member-payment/SavingsPaymentsList';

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
    // «Pagar con ahorro» (docs/pagar-con-ahorro.md): el backend dice si hoy se puede (desde diciembre).
    const [savingsPaymentAllowed, setSavingsPaymentAllowed] = useState(false);
    const [showSavingsPayment, setShowSavingsPayment] = useState(false);
    // Sube al pagar con ahorro: la lista «Pagado con ahorro» del panel se vuelve a leer.
    const [savingsPaymentsVersion, setSavingsPaymentsVersion] = useState(0);
    useEffect(() => {
        if (!groupId || !isOpen) return;
        let cancelled = false;
        fetch(`/api/admin/charges/group/${encodeURIComponent(groupId)}/pay-with-savings/status`, { cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : null))
            .then((body: { allowed?: boolean } | null) => { if (!cancelled) setSavingsPaymentAllowed(body?.allowed === true); })
            .catch(() => { if (!cancelled) setSavingsPaymentAllowed(false); });
        return () => { cancelled = true; };
    }, [groupId, isOpen]);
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
    // Las dos lecturas del monto no coincidieron (docs/ocr-banco-de-pruebas.md): el monto no
    // se precarga y hay que leerlo en la imagen.
    const amountReadings = pendingReceipts.find(r => r.intakeId === activeIntakeId)?.parsed.amountReadings;
    const receiptAmountWarning = amountReadings && amountReadings.length > 1
        ? `SOMA leyó el monto de dos formas (${amountReadings.map(a => '$' + a.toFixed(2)).join(' y ')}). Mira el monto en la imagen y escríbelo antes de registrar.`
        : null;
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
        return formatMemberName(member);
    };

    const getMemberShortName = (member: Member | undefined) => {
        if (!member) return '??';
        return formatMemberName(member);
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
            'extra_savings': 'Ahorro extra',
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
                fine = calculateFine(fineBase, new Date(fee.due_date), fee.type, fee.rules_config ?? groupConfig, currentTime);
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
                            totalFine += calculateFine(fineBase, new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime);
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
                className="animate-in fade-in slide-in-from-bottom-4 duration-300 flex h-dvh w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-3xl"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <PaymentPanelHeader
                  activeFamilyBreakdown={activeFamilyBreakdown}
                  activeIntakeId={activeIntakeId}
                  activeReceiptColor={activeReceiptColor}
                  applyReceipt={applyReceipt}
                  clearActiveReceipt={clearActiveReceipt}
                  handleClose={handleClose}
                  intakeId={intakeId}
                  isLoadingPendingReceipt={isLoadingPendingReceipt}
                  manualAmount={manualAmount}
                  pendingReceipts={pendingReceipts}
                  receiptData={receiptData}
                  receiptDateWarning={receiptDateWarning}
                  receiptAmountWarning={receiptAmountWarning}
                  onPayWithSavings={savingsPaymentAllowed && groupId && selectedMemberId ? () => setShowSavingsPayment(true) : undefined}
                  receiptImage={receiptImage}
                  selectedMemberId={selectedMemberId}
                  setAllocations={setAllocations}
                  setDismissTargetIntakeId={setDismissTargetIntakeId}
                  setEditingFeeId={setEditingFeeId}
                  setManualAmount={setManualAmount}
                  setPendingReceipts={setPendingReceipts}
                  setSelectedMemberId={setSelectedMemberId}
                  setShowImageLightbox={setShowImageLightbox}
                  setShowReceiptModal={setShowReceiptModal}
                />

                {groupId && selectedMemberId && (
                    <SavingsPaymentsList
                        groupId={groupId}
                        memberId={selectedMemberId}
                        refreshKey={savingsPaymentsVersion}
                        nameOf={(userId) => { const m = members.find((x) => x.id === userId); return m ? formatMemberName(m) : 'otro socio'; }}
                        onChanged={() => { if (onPaymentComplete) onPaymentComplete(true); }}
                    />
                )}

                {showSavingsPayment && groupId && selectedMemberId && (() => {
                    const owner = members.find((m) => m.id === selectedMemberId);
                    const savingsCharges = fees
                        .filter((f) => f.user_id === selectedMemberId && ['pending', 'partial'].includes(f.status) && f.type in PAYABLE_WITH_SAVINGS)
                        .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
                        .map((f) => ({ id: f.id, type: f.type, period: f.period, pending: r2(Number(f.amount) - (Number(f.paid_amount || 0) - Number(f.fine_amount || 0))) }))
                        .filter((c) => c.pending > 0);
                    const people = [...members]
                        .map((m) => ({ id: m.id, name: formatMemberName(m) }))
                        .sort((a, b) => (a.id === selectedMemberId ? -1 : b.id === selectedMemberId ? 1 : a.name.localeCompare(b.name)));
                    return (
                        <PayWithSavingsDialog
                            groupId={groupId}
                            memberId={selectedMemberId}
                            memberName={owner ? formatMemberName(owner) : 'el socio'}
                            people={people}
                            charges={savingsCharges}
                            onClose={() => setShowSavingsPayment(false)}
                            onDone={() => {
                                setShowSavingsPayment(false);
                                setSavingsPaymentsVersion((v) => v + 1);
                                if (onPaymentComplete) onPaymentComplete(true);
                            }}
                        />
                    );
                })()}

                {/* Grupos con ahorro extra (bolsas de capital): el comprobante de WhatsApp completo como depósito */}
                {intakeId && selectedMemberId && groupId && groupConfig?.extraSavings?.enabled && (
                    <ToExtraSavingsButton
                        groupId={groupId}
                        userId={selectedMemberId}
                        intakeId={intakeId}
                        receipt={receiptData}
                        amount={Number(manualAmount) || Number(receiptData?.amount) || 0}
                        minDeposit={Number(groupConfig.extraSavings.minDeposit ?? 20)}
                        onDone={async () => {
                            await loadPendingReceipts(selectedMemberId);
                            if (onPaymentComplete) onPaymentComplete(true);
                        }}
                    />
                )}

                {/* Grupos «Sin cuota en diciembre»: el ahorro de diciembre que el socio manda igual */}
                {intakeId && selectedMemberId && groupId && showsVoluntarySavings(groupConfig, receiptData?.date) && (
                    <ToVoluntarySavingsButton
                        groupId={groupId}
                        userId={selectedMemberId}
                        intakeId={intakeId}
                        receipt={receiptData}
                        amount={Number(manualAmount) || Number(receiptData?.amount) || 0}
                        onDone={async () => {
                            await loadPendingReceipts(selectedMemberId);
                            if (onPaymentComplete) onPaymentComplete(true);
                        }}
                    />
                )}

                {/* Body */}
                <PaymentPanelBody
                  allocations={allocations}
                  clearActiveReceipt={clearActiveReceipt}
                  confirmEdit={confirmEdit}
                  currentPeriod={currentPeriod}
                  editAmount={editAmount}
                  editingFeeId={editingFeeId}
                  expandedPeriods={expandedPeriods}
                  filteredMembers={filteredMembers}
                  formatPeriodLabel={formatPeriodLabel}
                  getFamilyInfo={getFamilyInfo}
                  getMemberFullName={getMemberFullName}
                  getMemberInitials={getMemberInitials}
                  getMemberShortName={getMemberShortName}
                  getTypeLabel={getTypeLabel}
                  loadPendingReceipts={loadPendingReceipts}
                  paymentBudget={paymentBudget}
                  remaining={remaining}
                  searchQuery={searchQuery}
                  selectedData={selectedData}
                  selectedMemberId={selectedMemberId}
                  setEditAmount={setEditAmount}
                  setEditingFeeId={setEditingFeeId}
                  setSearchQuery={setSearchQuery}
                  setSelectedMemberId={setSelectedMemberId}
                  startEdit={startEdit}
                  toggleAllocation={toggleAllocation}
                  togglePeriod={togglePeriod}
                  totalAllocated={totalAllocated}
                />

                {/* Footer */}
                {selectedMemberId && selectedData && Object.keys(allocations).length > 0 && (
                    <PaymentPanelFooter
                      allocations={allocations}
                      currentPeriod={currentPeriod}
                      fees={fees}
                      getFineBaseAmount={getFineBaseAmount}
                      groupConfig={groupConfig}
                      groupId={groupId}
                      handleClose={handleClose}
                      intakeId={intakeId}
                      isSubmitting={isSubmitting}
                      loadPendingReceipts={loadPendingReceipts}
                      onPaymentComplete={onPaymentComplete}
                      receiptData={receiptData}
                      selectedMemberId={selectedMemberId}
                      setIsSubmitting={setIsSubmitting}
                      totalAllocated={totalAllocated}
                    />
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
