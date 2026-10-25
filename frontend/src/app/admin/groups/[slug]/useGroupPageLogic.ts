import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { useTime } from '@/context/TimeContext';
import { Member, GroupDetails, Fee, GroupGlobalSummary } from './types';
import type { GroupConfig, LoanRecord } from './types';
import { calculateFine } from '@/utils/financialUtils';
import { computeFeesByMonth, computeGroupGlobalSummary, computePeriodData, computeMemberGlobalPending, computeSortedMembers, computeLoanChargesMonthly, computeMonthlyCashFlow } from './groupPageDerived';

export const useGroupPageLogic = () => {
    const params = useParams();
    const router = useRouter();
    const searchParams = useSearchParams();
    const activeTab = searchParams.get('tab') || 'overview';
    const focusedMemberId = searchParams.get('member');
    const { currentTime } = useTime();
    // OPTIMIZATION: Stable day key to avoid recalculations every second
    const stableDayKey = useMemo(() => {
        return `${currentTime.getFullYear()}-${currentTime.getMonth() + 1}-${currentTime.getDate()}`;
    }, [currentTime.getFullYear(), currentTime.getMonth(), currentTime.getDate()]);

    const [group, setGroup] = useState<GroupDetails | null>(null);
    const [loading, setLoading] = useState(true);
    const [collapsed, setCollapsed] = useState(false);
    const [fees, setFees] = useState<Fee[]>([]);
    const [groupConfig, setGroupConfig] = useState<GroupConfig>({});
    const [savingConfig, setSavingConfig] = useState(false);
    const [selectedModuleKey, setSelectedModuleKey] = useState<string | null>(null);
    const [showUnifiedConfig, setShowUnifiedConfig] = useState(false);

    // Modals State
    const [memberToRemove, setMemberToRemove] = useState<Member | null>(null);
    const [loanToDelete, setLoanToDelete] = useState<any | null>(null);
    const [showAddModal, setShowAddModal] = useState(false);
    const [showGenerateFeesModal, setShowGenerateFeesModal] = useState(false);
    const [showDeleteFeesModal, setShowDeleteFeesModal] = useState(false);
    const [feeSearchQuery, setFeeSearchQuery] = useState('');
    const [selectedMonthDate, setSelectedMonthDate] = useState<Date>(currentTime);
    const [selectedLoanMonthDate, setSelectedLoanMonthDate] = useState<Date>(currentTime);
    const [selectedActivityMonthDate, setSelectedActivityMonthDate] = useState<Date>(currentTime);
    const [showEditDueDateModal, setShowEditDueDateModal] = useState(false);
    const [newDueDate, setNewDueDate] = useState('');
    const [selectedDueDateTypes, setSelectedDueDateTypes] = useState<string[]>(['fee']);
    const [updatingDueDate, setUpdatingDueDate] = useState(false);
    const [paymentInfo, setPaymentInfo] = useState<{
        chargeId: string;
        baseAmount: number;
        fineAmount: number;
        chargeType: string;
    } | null>(null);
    const [fineExplanation, setFineExplanation] = useState<{
        show: boolean;
        chargeType: string;
        amount: number;
        dueDate: string;
        daysOverdue: number;
        fineType: string;
        fineAmount: number;
        memberName: string;
    } | null>(null);
    const [showVoucherModal, setShowVoucherModal] = useState(false);
    const [selectedVoucherMemberId, setSelectedVoucherMemberId] = useState<string | null>(null);

    // Loans State
    const [loans, setLoans] = useState<LoanRecord[]>([]);
    const [liquidity, setLiquidity] = useState({ totalPaid: 0, totalApproved: 0, availableLiquidity: 0 });
    const [loadingLoans, setLoadingLoans] = useState(false);
    const [voucherSimIndex, setVoucherSimIndex] = useState(0);

    // Confirmation Modals State
    const [chargeToDelete, setChargeToDelete] = useState<string | null>(null);
    const [showChargeDeleteConfirm, setShowChargeDeleteConfirm] = useState(false);

    // Sync selectedMonthDate once when simulated time arrives from API
    // (currentTime starts as real new Date() until TimeContext API resolves)
    const monthSyncedRef = useRef(false);
    useEffect(() => {
        if (!monthSyncedRef.current) {
            const initMonth = selectedMonthDate.getMonth();
            const simMonth = currentTime.getMonth();
            const initYear = selectedMonthDate.getFullYear();
            const simYear = currentTime.getFullYear();
            // If month/year differs, the simulated time arrived — sync
            if (initMonth !== simMonth || initYear !== simYear) {
                setSelectedMonthDate(new Date(currentTime));
                setSelectedLoanMonthDate(new Date(currentTime));
                setSelectedActivityMonthDate(new Date(currentTime));
                monthSyncedRef.current = true;
            }
        }
    }, [currentTime]);



    // Unified Data Fetching
    const fetchAllData = useCallback(async (isInitial = false) => {
        if (!params.slug) return;
        if (isInitial) setLoading(true);

        try {
            // Main requests that are always needed
            const requests: Promise<any>[] = [
                fetch(`/api/admin/groups/${params.slug}?t=${Date.now()}`).then(r => r.json()),
                fetch(`/api/admin/groups/${params.slug}/fees?t=${Date.now()}`).then(r => r.json())
            ];

            const [groupData, feesData] = await Promise.all(requests);

            setGroup(groupData);
            if (Number.isInteger(groupData.cycle_year)) {
                const cycleMonth = currentTime.getFullYear() === groupData.cycle_year
                    ? currentTime.getMonth()
                    : currentTime.getFullYear() < groupData.cycle_year ? 0 : 11;
                setSelectedMonthDate(previous => new Date(groupData.cycle_year, previous.getFullYear() === groupData.cycle_year ? previous.getMonth() : cycleMonth, 1));
                setSelectedLoanMonthDate(previous => new Date(groupData.cycle_year, previous.getFullYear() === groupData.cycle_year ? previous.getMonth() : cycleMonth, 1));
                setSelectedActivityMonthDate(previous => new Date(groupData.cycle_year, previous.getFullYear() === groupData.cycle_year ? previous.getMonth() : cycleMonth, 1));
            }
            setGroupConfig(groupData.modules_config || {});
            setFees(feesData.fees || []);

            // Now fetch specific tab data if needed
            if ((activeTab === 'prestamos' || activeTab === 'pagos' || activeTab === 'notificaciones' || activeTab === 'suspension' || (focusedMemberId && (activeTab === 'overview' || activeTab === 'reportes'))) && groupData.id) {
                const loanRequests = [
                    fetch(`/api/admin/loans/group/${groupData.id}?t=${Date.now()}`).then(r => r.json()),
                    fetch(`/api/admin/loans/liquidity/${groupData.id}?t=${Date.now()}`).then(r => r.json())
                ];
                const [loansData, liqData] = await Promise.all(loanRequests);
                setLoans(Array.isArray(loansData) ? loansData : []);
                setLiquidity({
                    totalPaid: Number(liqData?.totalPaid) || 0,
                    totalApproved: Number(liqData?.totalApproved) || 0,
                    availableLiquidity: Number(liqData?.availableLiquidity) || 0
                });
            }
        } catch (error) {
            console.error('Core fetch error:', error);
        } finally {
            if (isInitial) setLoading(false);
        }
    }, [params.slug, activeTab, focusedMemberId]);

    useEffect(() => {
        fetchAllData(true);
    }, [params.slug]); // Only trigger full reload on slug change

    useEffect(() => {
        if (!loading) {
            // When tab changes, we might need to fetch extra data if not already cached
            if (activeTab === 'prestamos' || activeTab === 'pagos' || activeTab === 'notificaciones' || activeTab === 'suspension' || (focusedMemberId && (activeTab === 'overview' || activeTab === 'reportes'))) {
                fetchAllData(false);
            }
        }
    }, [activeTab, focusedMemberId]);

    // Compatible legacy fetchers (in case other components use them)
    const fetchGroupDetails = () => fetchAllData(false);
    const fetchFees = () => fetchAllData(false);

    // Config Handlers
    const handleConfigUpdate = async (moduleKey: string, newConfig: any) => {
        const updatedConfig = { ...groupConfig, [moduleKey]: newConfig };
        setSavingConfig(true);
        try {
            const res = await fetch(`/api/admin/groups/${params.slug}/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ config: updatedConfig, groupId: group?.id })
            });
            if (!res.ok) throw new Error((await res.json()).error || 'No se pudo guardar la configuración');
            setGroupConfig(updatedConfig);
            await fetchGroupDetails();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo guardar la configuración');
            console.error('Error updating config:', error);
        } finally {
            setSavingConfig(false);
        }
    };

    const handleBulkConfigUpdate = async (newFullConfig: any) => {
        setSavingConfig(true);
        try {
            const res = await fetch(`/api/admin/groups/${params.slug}/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ config: newFullConfig, groupId: group?.id })
            });
            if (!res.ok) {
                const error = await res.json();
                throw new Error(error.error || error.message || 'No se pudo guardar la configuración');
            }
            setGroupConfig(newFullConfig);
            toast.success('Configuración actualizada correctamente');

            // Refresh to ensure we have the latest server state
            await fetchGroupDetails();
            return true;
        } catch (error) {
            console.error('Error updating config:', error);
            toast.error(error instanceof Error ? error.message : 'Error al guardar la configuración');
            return false;
        } finally {
            setSavingConfig(false);
        }
    };

    // Member Handlers
    const handleRemoveMember = async () => {
        if (!group || !memberToRemove) return;
        try {
            await fetch(`/api/admin/groups/${group.id}/members/${memberToRemove.id}`, {
                method: 'DELETE'
            });
            fetchGroupDetails();
            setMemberToRemove(null);
            toast.success('Miembro eliminado correctamente');
        } catch (error) {
            console.error('Error removing member:', error);
            toast.error('Error al eliminar miembro');
        }
    };

    const handleUpdateMember = async (userId: string, memberData: any) => {
        try {
            // 1. Update User Info
            const userRes = await fetch(`/api/admin/users/${userId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(memberData)
            });

            if (!userRes.ok) throw new Error('Error al actualizar datos del usuario');

            toast.success('Información actualizada correctamente');
            fetchGroupDetails();
        } catch (error: any) {
            console.error('Update error:', error);
            toast.error(error.message || 'Error al actualizar información');
            throw error;
        }
    };

    const getAvatarColor = (firstName: string, lastName: string) => {
        const name = `${firstName || ''}${lastName || ''}`;
        const colors = [
            'bg-emerald-500 text-white border-emerald-400 shadow-emerald-100',
            'bg-blue-500 text-white border-blue-400 shadow-blue-100',
            'bg-violet-500 text-white border-violet-400 shadow-violet-100',
            'bg-amber-500 text-white border-amber-400 shadow-amber-100',
            'bg-rose-500 text-white border-rose-400 shadow-rose-100',
            'bg-cyan-500 text-white border-cyan-400 shadow-cyan-100',
            'bg-indigo-500 text-white border-indigo-400 shadow-indigo-100',
            'bg-fuchsia-500 text-white border-fuchsia-400 shadow-fuchsia-100'
        ];
        let hash = 0;
        for (let i = 0; i < name.length; i++) {
            hash = name.charCodeAt(i) + ((hash << 5) - hash);
        }
        return colors[Math.abs(hash) % colors.length];
    };

    const calculateAge = (dateString?: string) => {
        if (!dateString) return null;
        const today = currentTime;
        const birthDate = new Date(dateString);
        let age = today.getFullYear() - birthDate.getFullYear();
        const m = today.getMonth() - birthDate.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
            age--;
        }
        return age;
    };

    // Fees Handlers
    const handleUpdateDueDate = async () => {
        if (!newDueDate) return;
        setUpdatingDueDate(true);
        try {
            const period = `${selectedMonthDate.getFullYear()}-${String(selectedMonthDate.getMonth() + 1).padStart(2, '0')}`;
            const res = await fetch(`/api/admin/groups/${params.slug}/fees/${period}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    due_date: newDueDate,
                    types: selectedDueDateTypes
                }),
            });
            if (!res.ok) throw new Error('Error al actualizar la fecha');
            toast.success('Fecha de vencimiento actualizada para este mes');
            await fetchFees();
            setShowEditDueDateModal(false);
        } catch (err: any) {
            console.error(err);
            toast.error(err.message);
        } finally {
            setUpdatingDueDate(false);
        }
    };

    const handleDeleteCharge = async (chargeId: string) => {
        setChargeToDelete(chargeId);
        setShowChargeDeleteConfirm(true);
    };

    const confirmDeleteCharge = async () => {
        if (!chargeToDelete) return;
        try {
            if (chargeToDelete.startsWith('sum-agasajo-')) {
                const userId = chargeToDelete.replace('sum-agasajo-', '');
                const m = periodData.members[userId];
                const chargeIds = m?.charges['agasajo']?.chargeIds;

                if (chargeIds && chargeIds.length > 0) {
                    await Promise.all(chargeIds.map((id: string) =>
                        fetch(`/api/admin/charges/${id}`, { method: 'DELETE' })
                    ));
                }
            } else {
                await fetch(`/api/admin/charges/${chargeToDelete}`, { method: 'DELETE' });
            }

            toast.success('Cargo(s) eliminado(s)');
            fetchFees();
        } catch (error) {
            console.error('Error deleting charge:', error);
            toast.error('Error al eliminar cargo');
        } finally {
            setShowChargeDeleteConfirm(false);
            setChargeToDelete(null);
        }
    };

    const handleGenerateFees = async (data: any) => {
        try {
            const response = await fetch(`/api/admin/groups/${params.slug}/fees`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });
            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.message || error.error || 'No se pudieron generar las cuotas');
            }
            const result = await response.json();
            toast.success(result.message || 'Cuotas generadas exitosamente');
            fetchGroupDetails();
            fetchFees();
        } catch (error) {
            console.error('Error generating fees:', error);
            toast.error(error instanceof Error ? error.message : 'Error al generar cuotas');
        }
    };

    const handleDeleteMonthlyCharges = async (periods: string[]) => {
        try {
            await Promise.all(periods.map(async (period) => {
                const response = await fetch(`/api/admin/groups/${params.slug}/fees/${period}`, {
                    method: 'DELETE',
                });
                if (!response.ok) throw new Error(`Failed to delete fees for ${period}`);
            }));
            toast.success(`Se eliminaron las cuotas de ${periods.length} meses seleccionados`);
            fetchGroupDetails();
            fetchFees(); // Added refresh here too which was missing in original but useful
        } catch (error) {
            console.error('Error deleting fees:', error);
            toast.error('Error al eliminar cuotas. Intente nuevamente.');
        }
    };

    const handleProcessPayment = async (chargeId: string, paidAmount?: number, fineAmount?: number, voucherUrl?: string, notes?: string) => {
        try {
            // Support for virtual summed Agasajo items
            if (chargeId.startsWith('sum-agasajo-')) {
                const userId = chargeId.replace('sum-agasajo-', '');
                const m = periodData.members[userId];
                const chargeIds = m?.charges['agasajo']?.chargeIds;

                if (chargeIds && chargeIds.length > 0) {
                    await Promise.all(chargeIds.map(async (id: string) => {
                        const fee = fees.find((f: any) => f.id === id);
                        if (fee && fee.status !== 'paid') {
                            // paid_amount puede ser solo multa preservada de un reclamo de
                            // ahorro (ver finalizeSource en charges.service.ts).
                            const unpaidAmount = Number(fee.amount) - (Number(fee.paid_amount || 0) - Number(fee.fine_amount || 0));
                            const currentFine = calculateFine(unpaidAmount, new Date(fee.due_date), 'agasajo', fee.rules_config ?? groupConfig, currentTime);
                            return handleProcessPayment(id, unpaidAmount + currentFine, currentFine, voucherUrl, notes);
                        }
                    }));
                    return;
                }
            }

            const body: any = { status: 'paid' };
            if (paidAmount !== undefined) body.paidAmount = paidAmount;
            if (fineAmount !== undefined) body.fineAmount = fineAmount;
            if (voucherUrl !== undefined) body.voucherUrl = voucherUrl;
            if (notes !== undefined) body.notes = notes;

            // Use simulated time for payment date
            body.paidAt = currentTime.toISOString();

            const res = await fetch(`/api/admin/charges/${chargeId}/status`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
            if (!res.ok) throw new Error('Failed to update status');

            toast.success('Pago registrado exitosamente');
            setPaymentInfo(null);
            fetchFees();
        } catch (error) {
            console.error(error);
            toast.error('Error al procesar pago');
        }
    };

    // Voucher Preview State
    const [voucherPreview, setVoucherPreview] = useState<{
        isOpen: boolean;
        voucherUrl?: string;
        date: string;
        amount: number;
        description: string;
        chargeIds?: string[];
        notes?: string;
        vouchers?: any[];
    }>({ isOpen: false, date: '', amount: 0, description: '' });

    const handleViewVoucher = (
        voucherUrl: string | undefined,
        date: string,
        amount: number,
        description: string,
        chargeIds?: string[],
        notes?: string,
        vouchers?: any[]
    ) => {
        setVoucherPreview({
            isOpen: true,
            voucherUrl,
            date,
            amount,
            description,
            chargeIds,
            notes,
            vouchers: vouchers || []
        });
    };

    const handleDeleteVoucher = async () => {
        try {
            // Legacy / Bulk revert: revert EVERYTHING sharing the current primary voucher URL.
            // (El borrado de una sola asignación se retiró: no tenía proxy y descuadraba la multa.)
            const primaryChargeId = voucherPreview.chargeIds?.[0];
            if (!primaryChargeId) {
                toast.error("No se pudo identificar el pago a eliminar.");
                return;
            }
            const res = await fetch(`/api/admin/charges/${primaryChargeId}/revert`, {
                method: 'DELETE'
            });

            if (!res.ok) throw new Error('Failed to delete voucher');

            toast.success('Comprobante eliminado/revertido correctamente');
            setVoucherPreview(prev => ({ ...prev, isOpen: false }));
            fetchFees();
        } catch (error) {
            console.error('Error deleting voucher:', error);
            toast.error('Error al eliminar comprobante');
        }
    };


    const handleTogglePayCharge = async (chargeId: string, currentStatus: string, baseAmount: number, fineAmount: number = 0, chargeType: string = '') => {
        if (currentStatus === 'paid') {
            try {
                await fetch(`/api/admin/charges/${chargeId}/status`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: 'pending' })
                });
                toast.success('Cargo marcado como pendiente');
                fetchFees();
            } catch (error) {
                console.error('Error updating charge:', error);
                toast.error('Error al actualizar cargo');
            }
            return;
        }

        // Always pay with fine if it exists
        handleProcessPayment(chargeId, Number(baseAmount) + Number(fineAmount), Number(fineAmount));
    };



    // Voucher Handling (Real OCR + Smart Matching)
    const handleAnalyzeVoucher = async (file: File): Promise<any> => {
        // Dynamic import to avoid SSR issues
        const Tesseract = (await import('tesseract.js')).default;
        const { data: { text } } = await Tesseract.recognize(file, 'spa');

        console.log("OCR Raw Text:", text); // Debugging
        const cleanLines = text.split('\n').map(l => l.trim()).filter(l => l);
        const lowerText = text.toLowerCase();

        // 1. EXTRACT AMOUNT
        const currencyRegex = /(?:\$|USD|monto|valor|total|importe)[:\s]*\$?\s*([0-9]+[.,][0-9]{2})/gi;
        let amountCandidates: number[] = [];
        let match;
        while ((match = currencyRegex.exec(text)) !== null) {
            amountCandidates.push(parseFloat(match[1].replace(',', '.')));
        }
        const anyNumberRegex = /\$?\s*([0-9]+[.,][0-9]{2})/g;
        while ((match = anyNumberRegex.exec(text)) !== null) {
            amountCandidates.push(parseFloat(match[1].replace(',', '.')));
        }
        const extractedAmount = amountCandidates.length > 0 ? Math.max(...amountCandidates) : 0;

        // 2. EXTRACT DATE (Fuzzy Spanish Support - handling "ene2026")
        // Matches: 19 ene 2026, 19 ene2026, 19/01/2026
        const dateRegex = /(\d{1,2})[\s\/\.-]+(?:de\s)?([a-zA-Z]{3,}|0?[1-9]|1[0-2])[\s\/\.-]*(?:del\s)?(20\d{2}|\d{2})/gi;
        let extractedDate = new Date().toISOString().split('T')[0];

        const dateMatches = [...text.matchAll(dateRegex)];
        if (dateMatches.length > 0) {
            for (const m of dateMatches) {
                const day = m[1].padStart(2, '0');
                let rawMonth = m[2].toLowerCase();
                let year = m[3].length === 2 ? `20${m[3]}` : m[3];

                let month = '01';
                const monthMap: Record<string, string> = {
                    'ene': '01', 'jan': '01', 'inv': '01',
                    'feb': '02', 'fev': '02',
                    'mar': '03',
                    'abr': '04', 'apr': '04',
                    'may': '05', 'mai': '05',
                    'jun': '06',
                    'jul': '07',
                    'ago': '08', 'aug': '08',
                    'sep': '09', 'set': '09',
                    'oct': '10', 'out': '10',
                    'nov': '11',
                    'dic': '12', 'dec': '12'
                };

                if (!isNaN(parseInt(rawMonth))) {
                    month = rawMonth.padStart(2, '0');
                } else {
                    const key = Object.keys(monthMap).find(k => rawMonth.includes(k));
                    if (key) month = monthMap[key];
                }

                const parsed = new Date(`${year}-${month}-${day}`);
                if (!isNaN(parsed.getTime())) {
                    extractedDate = `${year}-${month}-${day}`;
                    break;
                }
            }
        }

        // 3. EXTRACT NAMES & ACCOUNTS
        let originOwner = "";
        let destinationOwner = "";
        let originAccount = "";
        let destinationAccount = "";

        // Heuristic: iterate lines to find Context blocks
        let currentContext = 'unknown'; // 'origin' | 'destination'

        for (let i = 0; i < cleanLines.length; i++) {
            const line = cleanLines[i].toLowerCase();

            // Detect Context
            if (line.includes('origen') || line.includes('debita')) currentContext = 'origin';
            if (line.includes('destino') || line.includes('beneficia') || line.includes('acredita')) currentContext = 'destination';

            // Extract Name
            if (line.includes('nombre')) {
                const namePart = cleanLines[i].split(/nombre[:\s]*/i)[1] || "";
                // If empty, check next line
                const nameVal = namePart.trim() || (cleanLines[i + 1] && !cleanLines[i + 1].includes(':') ? cleanLines[i + 1] : "");

                if (nameVal) {
                    if (currentContext === 'origin' && !originOwner) originOwner = nameVal;
                    else if (currentContext === 'destination' && !destinationOwner) destinationOwner = nameVal;
                    // If context is unknown, assume first is Origin, second is Dest
                    else if (currentContext === 'unknown') {
                        if (!originOwner) originOwner = nameVal;
                        else if (!destinationOwner) destinationOwner = nameVal;
                    }
                }
            }

            // Extract Account
            if (line.includes('cuenta')) {
                const accMatch = cleanLines[i].match(/(\d[\d\.]+\d|\*{4,}\d+)/);
                // If match on this line?
                let accVal = accMatch ? accMatch[0] : "";
                // If not, check next line
                if (!accVal && cleanLines[i + 1]) {
                    const nextMatch = cleanLines[i + 1].match(/(\d[\d\.]+\d|\*{4,}\d+)/);
                    if (nextMatch) accVal = nextMatch[0];
                }

                if (accVal) {
                    if (currentContext === 'origin' && !originAccount) originAccount = accVal;
                    else if (currentContext === 'destination' && !destinationAccount) destinationAccount = accVal;
                }
            }
        }

        const configuredDestination = groupConfig.receipts?.destinationAccount;
        const receivingAccount = configuredDestination === undefined ? '' : String(configuredDestination);
        if (receivingAccount && destinationAccount.endsWith(receivingAccount.slice(-4))) {
            destinationAccount = receivingAccount;
        }

        // 4. IDENTIFY BANK & TX ID
        let bankName = "";
        if (lowerText.includes('pichincha')) bankName = "Banco Pichincha";
        else if (lowerText.includes('guayaquil')) bankName = "Banco Guayaquil";
        else if (lowerText.includes('produbanco')) bankName = "Produbanco";
        else if (lowerText.includes('pacifico')) bankName = "Banco del Pacífico";
        else if (lowerText.includes('internacional')) bankName = "Banco Internacional";

        const txRegex = /(?:documento|comprobante|transacción|referencia)[:\s]*(\d+)/i;
        const txMatch = text.match(txRegex);
        const transactionId = txMatch ? txMatch[1] : "";

        // 5. SMART MATCHING
        let matchedCharges: any[] = [];
        let note = "";

        // Attempt Member Match by Name if truncated
        let matchedMemberId = selectedVoucherMemberId;

        // If we extracted a name but don't have a selected member, OR if we want to cross-verify
        if (originOwner || destinationOwner) {
            // Try to find a member that matches
            const nameToSearch = (originOwner + " " + destinationOwner).toLowerCase().replace(/\./g, '');
            const foundMember = Object.values(periodData.members).find((m: any) => {
                const mName = `${m.first_name} ${m.last_name} ${m.second_last_name}`.toLowerCase();
                // Check if the extracted partial name is inside the full member name
                return mName.includes(nameToSearch.split(' ')[0]); // Simple check first word
            });
            if (foundMember && !matchedMemberId) {
                matchedMemberId = (foundMember as any).user_id;
                note = `Miembro detectado por nombre: ${(foundMember as any).first_name}`;
            }
        }

        if (matchedMemberId && periodData.members[matchedMemberId] && extractedAmount > 0) {
            const member = periodData.members[matchedMemberId];
            const pendingCharges = Object.values(member.charges).filter((c: any) => c.status !== 'paid');

            const totalPending = pendingCharges.reduce((sum: number, c: any) => sum + Number(c.amount) + Number(c.fine || 0), 0);
            if (Math.abs(totalPending - extractedAmount) < 0.05) {
                matchedCharges = pendingCharges;
                note = note ? note + " | Coincide Total." : "Coincide con el total pendiente.";
            } else {
                const exactMatch = pendingCharges.find((c: any) => Math.abs(Number(c.amount) + Number(c.fine || 0) - extractedAmount) < 0.05);
                if (exactMatch) {
                    matchedCharges = [exactMatch];
                    note = note ? note + " | Coincide Cargo." : `Coincide con el cargo: ${(exactMatch as any).type}`;
                }
            }
        }

        return {
            bankName,
            transactionId,
            amount: extractedAmount > 0 ? extractedAmount : undefined,
            date: extractedDate,
            originAccount,
            originOwner,
            destinationAccount,
            destinationOwner,
            matchedCharges,
            note,
            rawText: cleanLines.join('\n')
        }

        setShowVoucherModal(false);
        setSelectedVoucherMemberId(null);
    };


    const handleConfirmVoucher = async (data: any) => {
        console.log('Voucher Confirmed:', data);

        const itemsToPay = data.allocations || data.matchedCharges || [];
        const voucherUrl = "processed-metadata-only";

        // Bundle all extracted OCR data into a structured JSON string
        const structuredNotes = JSON.stringify({
            bankName: data.bankName,
            transactionId: data.transactionId,
            originOwner: data.originOwner,
            originAccount: data.originAccount,
            destinationOwner: data.destinationOwner,
            destinationAccount: data.destinationAccount,
            recordedAt: data.recordedAt,
            analysisNote: data.note,
            rawText: data.rawText?.substring(0, 1000)
        });

        if (itemsToPay.length > 0) {
            let processedCount = 0;
            // Process payments for all allocated/matched charges
            for (const item of itemsToPay) {
                const chargeId = item.feeId || item.id;
                const amount = Number(item.amount);
                const fine = Number(item.fine || 0);

                if (chargeId) {
                    await handleProcessPayment(chargeId, amount, fine, voucherUrl, structuredNotes);
                    processedCount++;
                }
            }
            toast.success(`Pago de $${data.amount} aplicado a ${processedCount} cargos seleccionados.`);
        } else {
            toast.error('No hay cargos seleccionados para pagar.');
        }

        setShowVoucherModal(false);
        setSelectedVoucherMemberId(null);
        await fetchFees(); // Refresh data
    };

    const handleAssignFamilyHead = async (memberId: string, familyHeadId: string | null) => {
        try {
            const res = await fetch(`/api/admin/groups/${params.slug}/members/${memberId}/family-head`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ headId: familyHeadId })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Error asignando cabeza");
            }
            await fetchGroupDetails(); // Refresh group structure
            return { success: true };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || "Error asignando cabeza de familia");
            return { success: false };
        }
    };

    const handleSetNotificationMode = async (memberId: string, mode: 'own' | 'head_only' | 'both') => {
        try {
            const res = await fetch(`/api/admin/groups/${params.slug}/members/${memberId}/notification-mode`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Error configurando notificaciones");
            }
            await fetchGroupDetails(); // Refresh group structure
            return { success: true };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || "Error configurando el modo de notificación");
            return { success: false };
        }
    };

    // Fase 8C: marca/desmarca a un miembro como administrador del grupo -- recibe por
    // WhatsApp las alertas de casos dudosos que el sistema automático de pagos no
    // puede resolver solo.
    const handleSetGroupAdmin = async (memberId: string, isGroupAdmin: boolean) => {
        try {
            const res = await fetch(`/api/admin/groups/${params.slug}/members/${memberId}/group-admin`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ isGroupAdmin })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Error asignando administrador de grupo");
            }
            await fetchGroupDetails();
            return { success: true };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || "Error asignando administrador de grupo");
            return { success: false };
        }
    };

    // Suspensión de socio (freno persistente en group_members.status) -- ver
    // GUIA panel "Suspensión": deja de generar cuotas nuevas y de recibir
    // notificaciones automáticas, sin borrar su historial de cargos/préstamos.
    const handleSetMemberSuspension = async (memberId: string, suspended: boolean, reason?: string) => {
        try {
            const res = await fetch(`/api/admin/groups/${params.slug}/members/${memberId}/suspension`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ suspended, reason })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || "Error actualizando la suspensión");
            }
            toast.success(suspended ? 'Socio suspendido' : 'Socio reactivado');
            await fetchGroupDetails();
            return { success: true };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || "Error actualizando la suspensión");
            return { success: false };
        }
    };

    // Panel de Suspensión: omite (borra) las cuotas fee/agasajo/adminFee pendientes
    // o parciales que el admin eligió puntualmente en el modal de detalle por ítem.
    // Los que ya tienen un pago aplicado (voucher_allocations) no se tocan -- el
    // backend los reporta en `skipped` en vez de borrarlos.
    const handleDeletePendingFees = async (memberId: string, chargeIds: string[], asOfDate?: string) => {
        try {
            const res = await fetch(`/api/admin/charges/group/${group?.id}/member/${memberId}/pending-fees`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chargeIds, asOfDate: asOfDate || currentTime.toISOString() })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Error eliminando aportes pendientes');
            }
            const result = await res.json();
            if (result.skipped?.length > 0) {
                toast.warning(`${result.deleted} aporte(s) eliminado(s). ${result.skipped.length} tenían pago aplicado y no se tocaron.`);
            } else if (result.frozenFines > 0) {
                toast.success(`${result.deleted} aporte(s) eliminado(s). ${result.frozenFines} multa(s) ya generada(s) se mantienen como deuda aparte.`);
            } else {
                toast.success(`${result.deleted} aporte(s) pendiente(s) eliminado(s).`);
            }
            await fetchGroupDetails();
            return { success: true, ...result };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || 'Error eliminando aportes pendientes');
            return { success: false };
        }
    };

    // Panel de Suspensión, nivel 2: compensa el ahorro (fee/agasajo pagados) de un
    // socio -- o del conjunto de socios en linkedUserIds (por defecto su familia,
    // resuelta en el backend; el picker de "vincular miembro" del panel puede pasar
    // cualquier combinación de socios del grupo) -- contra deudas pendientes. Usa un
    // ledger de traspaso interno (internal_transfers): nunca reasigna comprobantes ni
    // toca la cuota de ahorro ya pagada, así que un mes ya cerrado no se reabre.
    const handleSettleMemberSavings = async (memberId: string, chargeIds?: string[], linkedUserIds?: string[], asOfDate?: string) => {
        try {
            const res = await fetch(`/api/admin/charges/group/${group?.id}/member/${memberId}/settle-savings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    asOfDate: asOfDate || currentTime.toISOString(),
                    ...(chargeIds ? { chargeIds } : {}),
                    ...(linkedUserIds ? { linkedUserIds } : {}),
                })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Error liquidando ahorro');
            }
            const result = await res.json();
            if (result.applied > 0) {
                toast.success(`Se compensaron $${result.applied.toFixed(2)} de ahorro contra deudas pendientes.`);
            } else {
                toast.info('No hay ahorro y deuda pendiente que compensar.');
            }
            await fetchAllData(false);
            return { success: true, ...result };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || 'Error liquidando ahorro');
            return { success: false };
        }
    };

    // Panel de Suspensión: condona el interés pendiente de las cuotas de un préstamo
    // que el admin eligió puntualmente en el modal de "Interés Préstamos" (el capital
    // se mantiene exigible). Sin chargeIds, condona todas las cuotas pendientes del
    // préstamo. Ver LoansService.waiveLoanInterest.
    const handleWaiveLoanInterest = async (loanId: string, chargeIds?: string[]) => {
        try {
            const res = await fetch(`/api/admin/loans/${loanId}/waive-interest`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(chargeIds ? { chargeIds } : {})
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Error condonando el interés');
            }
            const result = await res.json();
            toast.success(`Interés condonado en ${result.waivedCharges} cuota(s).`);
            await fetchAllData(false);
            return { success: true, ...result };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || 'Error condonando el interés');
            return { success: false };
        }
    };

    // Panel de Suspensión, Fase 2: consolida todo el capital futuro pendiente/parcial
    // de un préstamo en una sola cuota que arrastra como el agasajo (sin multa). Ver
    // LoansService.consolidateLoanCapital.
    const handleConsolidateLoanCapital = async (loanId: string, asOfDate?: string) => {
        try {
            const res = await fetch(`/api/admin/loans/${loanId}/consolidate-capital`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ asOfDate: asOfDate || currentTime.toISOString() })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Error consolidando el capital');
            }
            const result = await res.json();
            if (result.consolidatedCharges > 0) {
                toast.success(`Capital consolidado: $${result.remainingCapital.toFixed(2)} en una sola cuota.`);
            } else {
                toast.info('No hay capital pendiente que consolidar en este préstamo.');
            }
            await fetchAllData(false);
            return { success: true, ...result };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || 'Error consolidando el capital');
            return { success: false };
        }
    };

    // Panel de Suspensión (Fase 5): deshace una acción registrada en
    // member_action_log (eliminar aportes, condonar interés o liquidar con
    // ahorro). El backend rechaza (todo o nada) si algo cambió desde entonces.
    const handleUndoMemberAction = async (memberId: string, actionId: string) => {
        try {
            const res = await fetch(`/api/admin/charges/group/${group?.id}/member/${memberId}/actions/${actionId}/undo`, {
                method: 'POST'
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Error deshaciendo la acción');
            }
            toast.success('Acción deshecha correctamente.');
            await fetchAllData(false);
            return { success: true };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || 'Error deshaciendo la acción');
            return { success: false };
        }
    };

    const handleSendClosureReport = async (memberId: string) => {
        try {
            const res = await fetch(`/api/admin/charges/group/${group?.id}/member/${memberId}/send-closure-report`, {
                method: 'POST'
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Error enviando el resumen');
            }
            const data = await res.json();
            if (!data.success) {
                toast.error(data.reason === 'no_phone' ? 'El miembro no tiene teléfono registrado.' : 'No se pudo enviar el resumen.');
                return { success: false };
            }
            toast.success('Resumen de cierre enviado por WhatsApp.');
            return { success: true };
        } catch (e: any) {
            console.error(e);
            toast.error(e.message || 'Error enviando el resumen');
            return { success: false };
        }
    };

    // --- LOANS LOGIC ---
    const fetchLoans = async () => {
        if (!params.slug) return;
        setLoadingLoans(true);
        try {
            // We use group.id or params.slug if backend supports it. Better to find group id.
            if (!group?.id) return;
            const res = await fetch(`/api/admin/loans/group/${group.id}?t=${Date.now()}`);
            const data = await res.json();
            setLoans(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error('Error fetching loans:', error);
        } finally {
            setLoadingLoans(false);
        }
    };

    const fetchLiquidity = async () => {
        if (!group?.id) return;
        try {
            const res = await fetch(`/api/admin/loans/liquidity/${group.id}?t=${Date.now()}`);
            const data = await res.json();
            setLiquidity({
                totalPaid: Number(data?.totalPaid) || 0,
                totalApproved: Number(data?.totalApproved) || 0,
                availableLiquidity: Number(data?.availableLiquidity) || 0
            });
        } catch (error) {
            console.error('Error fetching liquidity:', error);
        }
    };

    const handleLoanRequest = async (data: any) => {
        try {
            const res = await fetch(`/api/admin/loans/request`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...data, groupId: group?.id })
            });
            if (!res.ok) {
                const error = await res.json();
                throw new Error(error.message || error.error || 'Error al solicitar préstamo');
            }
            toast.success('Préstamo generado correctamente');
            fetchLoans();
            fetchFees();
            fetchLiquidity();
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo enviar la solicitud');
            return false;
        }
    };

    const handleRestructureSuccess = async () => {
        await Promise.all([
            fetchLoans(),
            fetchFees(),
            fetchLiquidity()
        ]);
    };

    const handleApproveLoan = async (loanId: string, approvedAmount: number) => {
        try {
            const res = await fetch(`/api/admin/loans/approve/${loanId}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ approvedAmount })
            });
            if (!res.ok) throw new Error('Error al aprobar préstamo');
            toast.success('Préstamo aprobado');
            fetchLoans();
            fetchLiquidity();
        } catch (error) {
            toast.error('No se pudo aprobar el préstamo');
        }
    };

    const handleDeleteLoan = async () => {
        if (!loanToDelete) return;
        try {
            const res = await fetch(`/api/admin/loans/delete/${loanToDelete.id}`, {
                method: 'POST'
            });
            if (!res.ok) throw new Error('Error al eliminar préstamo');
            toast.success('Préstamo eliminado');
            setLoanToDelete(null);
            fetchLoans();
            fetchFees();
            fetchLiquidity();
        } catch (error) {
            toast.error('No se pudo eliminar el préstamo');
        }
    };

    // Fine Calculation logic moved to src/utils/financialUtils.ts

    // Fees By Month Aggregation
    const feesByMonth = useMemo(() => computeFeesByMonth({ currentTime, fees, members: group?.members, groupConfig, loans, stableDayKey }), [fees, stableDayKey, group?.members, loans, groupConfig]);





    // Global Summary
    const groupGlobalSummary: GroupGlobalSummary = useMemo(() => computeGroupGlobalSummary({ currentTime, fees, groupConfig, loans }), [fees, currentTime, loans, groupConfig]);

    // Period Data Logic
    const currentMonthKey = `${selectedMonthDate.getFullYear()}-${String(selectedMonthDate.getMonth() + 1).padStart(2, '0')}`;

    const periodData = useMemo(() => computePeriodData({ currentMonthKey, feesByMonth, members: group?.members }), [group?.members, feesByMonth, currentMonthKey]);

    // Agasajo Carry-Over Logic Removed (Replaced by Reducer Logic)

    // Calculate Global Pending Amount per Member (Total Debt across all months)
    const memberGlobalPending = useMemo(() => computeMemberGlobalPending({ fees, groupConfig, loans, stableDayKey }), [fees, stableDayKey, loans, groupConfig]);

    const sortedMembers = useMemo(() => computeSortedMembers({ feeSearchQuery, memberGlobalPending, periodMembers: periodData.members }), [periodData.members, memberGlobalPending, feeSearchQuery]);

    const showAgasajoColumn = groupConfig.agasajo?.enabled && sortedMembers.some((m: any) => Object.values(m.charges).some((c: any) => c.type === 'agasajo' || c.type === 'Agasajo'));
    const showAdminColumn = groupConfig.adminFee?.enabled && sortedMembers.some((m: any) => m.charges['adminFee'] || m.charges['admin_fee']);

    const navigateMonth = (direction: 'prev' | 'next') => {
        const newDate = new Date(selectedMonthDate);
        const cycleYear = group?.cycle_year ?? newDate.getFullYear();
        newDate.setFullYear(cycleYear, Math.max(0, Math.min(11, newDate.getMonth() + (direction === 'next' ? 1 : -1))), 1);
        setSelectedMonthDate(newDate);
    };

    const navigateLoanMonth = (direction: 'prev' | 'next') => {
        const newDate = new Date(selectedLoanMonthDate);
        const cycleYear = group?.cycle_year ?? newDate.getFullYear();
        newDate.setFullYear(cycleYear, Math.max(0, Math.min(11, newDate.getMonth() + (direction === 'next' ? 1 : -1))), 1);
        setSelectedLoanMonthDate(newDate);
    };

    const navigateActivityMonth = (direction: 'prev' | 'next') => {
        const newDate = new Date(selectedActivityMonthDate);
        const cycleYear = group?.cycle_year ?? newDate.getFullYear();
        newDate.setFullYear(cycleYear, Math.max(0, Math.min(11, newDate.getMonth() + (direction === 'next' ? 1 : -1))), 1);
        setSelectedActivityMonthDate(newDate);
    };

    // Loan Management Derived
    const loanChargesMonthly = useMemo(() => computeLoanChargesMonthly({ fees, selectedLoanMonthDate }), [fees, selectedLoanMonthDate]);

    // Monthly Cash Flow (Real money entered in the selected month, regardless of fee period)
    const monthlyCashFlow = useMemo(() => computeMonthlyCashFlow({ fees, selectedMonthDate }), [fees, selectedMonthDate]);

    return {
        // State
        group, loading, collapsed, setCollapsed,
        fees, activeTab,
        groupConfig,
        savingConfig,
        selectedModuleKey, setSelectedModuleKey,
        memberToRemove, setMemberToRemove,
        loanToDelete, setLoanToDelete,
        showAddModal, setShowAddModal,
        showGenerateFeesModal, setShowGenerateFeesModal,
        showDeleteFeesModal, setShowDeleteFeesModal,
        feeSearchQuery, setFeeSearchQuery,
        selectedMonthDate, setSelectedMonthDate,
        selectedLoanMonthDate, setSelectedLoanMonthDate,
        showEditDueDateModal, setShowEditDueDateModal,
        newDueDate, setNewDueDate,
        selectedDueDateTypes, setSelectedDueDateTypes,
        updatingDueDate,
        paymentInfo, setPaymentInfo,
        fineExplanation, setFineExplanation,
        showVoucherModal, setShowVoucherModal,

        // Data & Derived
        groupGlobalSummary,
        periodData,
        sortedMembers,
        showAgasajoColumn,
        showAdminColumn,
        currentTime,
        calculateFine,
        loanChargesMonthly,
        monthlyCashFlow,

        // Handlers
        fetchGroupDetails,
        fetchFees,
        handleConfigUpdate,
        handleBulkConfigUpdate,
        handleRemoveMember,
        handleUpdateMember,
        getAvatarColor,
        calculateAge,
        handleUpdateDueDate,
        handleDeleteCharge,
        handleGenerateFees,
        handleDeleteMonthlyCharges,
        handleProcessPayment,
        handleTogglePayCharge,
        handleAnalyzeVoucher,
        confirmDeleteCharge,
        showChargeDeleteConfirm,
        setShowChargeDeleteConfirm,

        handleConfirmVoucher,
        handleAssignFamilyHead,
        handleSetNotificationMode,
        handleSetGroupAdmin,
        handleSetMemberSuspension,
        handleDeletePendingFees,
        handleWaiveLoanInterest,
        handleConsolidateLoanCapital,
        handleSettleMemberSavings,
        handleUndoMemberAction,
        handleSendClosureReport,
        selectedVoucherMemberId,
        setSelectedVoucherMemberId,

        // New Voucher Handlers
        handleViewVoucher,
        handleDeleteVoucher,
        voucherPreview,
        setVoucherPreview,

        // Loans
        loans,
        liquidity,
        loadingLoans,
        handleLoanRequest,
        handleDeleteLoan,
        handleRestructureSuccess,

        navigateMonth,
        navigateLoanMonth,
        navigateActivityMonth,
        selectedActivityMonthDate,
        router,
        searchParams,
        params,
        showUnifiedConfig, setShowUnifiedConfig
    };
};
