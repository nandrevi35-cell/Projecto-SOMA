import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { useTime } from '@/context/TimeContext';
import { Member, GroupDetails, Fee } from './types';
import type { GroupConfig, LoanRecord } from './types';
import { apiErrorMessage, loanRequestApprovalPayload, loanRequestRejectionPayload } from '@/lib/apiPayloads';
import type { AdminLoanRequest } from '@/lib/loanRequests';
import { computeFeesByMonth, computePeriodData, computeMemberGlobalPending, computeSortedMembers } from './groupPageDerived';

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
    const [feeSearchQuery, setFeeSearchQuery] = useState('');
    const [selectedMonthDate, setSelectedMonthDate] = useState<Date>(currentTime);
    const [showEditDueDateModal, setShowEditDueDateModal] = useState(false);
    const [newDueDate, setNewDueDate] = useState('');
    const [selectedDueDateTypes, setSelectedDueDateTypes] = useState<string[]>(['fee']);
    const [updatingDueDate, setUpdatingDueDate] = useState(false);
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

    // Loans State
    const [loans, setLoans] = useState<LoanRecord[]>([]);
    const [liquidity, setLiquidity] = useState({ totalPaid: 0, totalApproved: 0, availableLiquidity: 0 });
    const [loadingLoans, setLoadingLoans] = useState(false);
    // Solicitudes de préstamo de los socios (bandeja en Caja → Préstamos → Solicitudes)
    const [loanRequests, setLoanRequests] = useState<AdminLoanRequest[]>([]);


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
            }
            setGroupConfig(groupData.modules_config || {});
            setFees(feesData.fees || []);

            // Now fetch specific tab data if needed
            if ((activeTab === 'prestamos' || activeTab === 'pagos' || activeTab === 'notificaciones' || activeTab === 'suspension' || (focusedMemberId && (activeTab === 'overview' || activeTab === 'reportes'))) && groupData.id) {
                const loanFetches = [
                    fetch(`/api/admin/loans/group/${groupData.id}?t=${Date.now()}`).then(r => r.json()),
                    fetch(`/api/admin/loans/liquidity/${groupData.id}?t=${Date.now()}`).then(r => r.json()),
                    fetch(`/api/admin/loan-requests/group/${groupData.id}?t=${Date.now()}`).then(r => r.json()).catch(() => [])
                ];
                const [loansData, liqData, requestsData] = await Promise.all(loanFetches);
                setLoans(Array.isArray(loansData) ? loansData : []);
                setLoanRequests(Array.isArray(requestsData) ? requestsData : []);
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
            const res = await fetch(`/api/admin/groups/${group.id}/members/${memberToRemove.id}`, {
                method: 'DELETE'
            });
            if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), 'Error al eliminar miembro'));
            fetchGroupDetails();
            fetchFees();
            setMemberToRemove(null);
            toast.success('Miembro eliminado correctamente');
        } catch (error) {
            console.error('Error removing member:', error);
            toast.error(error instanceof Error ? error.message : 'Error al eliminar miembro');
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

    const handleDeleteMonthlyCharges = async (periods: string[], types?: string[]) => {
        try {
            const query = types?.length ? `?types=${encodeURIComponent(types.join(','))}` : '';
            const results = await Promise.all(periods.map(async (period) => {
                const response = await fetch(`/api/admin/groups/${params.slug}/fees/${period}${query}`, {
                    method: 'DELETE',
                });
                if (!response.ok) throw new Error(`Failed to delete fees for ${period}`);
                return response.json() as Promise<{ deleted?: number; skipped?: number }>;
            }));
            const deleted = results.reduce((s, r) => s + (r.deleted || 0), 0);
            const skipped = results.reduce((s, r) => s + (r.skipped || 0), 0);
            toast.success(`Se eliminaron ${deleted} cuotas sin pagos de ${periods.length} meses`);
            if (skipped > 0) {
                toast.warning(`${skipped} cuotas con pagos registrados se conservaron. Elimina primero su comprobante desde Historial.`);
            }
            fetchGroupDetails();
            fetchFees(); // Added refresh here too which was missing in original but useful
        } catch (error) {
            console.error('Error deleting fees:', error);
            toast.error('Error al eliminar cuotas. Intente nuevamente.');
        }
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
            // Con bolsas de capital solo se cruza el ahorro libre; lo prestado a otros socios espera a que vuelva.
            const lent = Number(result.lentSavings) || 0;
            const lentNote = lent > 0 ? ` $${lent.toFixed(2)} de su ahorro están prestados y se podrán usar cuando vuelvan.` : '';
            if (result.applied > 0) {
                toast.success(`Se compensaron $${result.applied.toFixed(2)} de ahorro contra deudas pendientes.${lentNote}`);
            } else if (lent > 0) {
                toast.info(`No hay ahorro libre para compensar ahora.${lentNote}`);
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

    const fetchLoanRequests = async () => {
        if (!group?.id) return;
        try {
            const res = await fetch(`/api/admin/loan-requests/group/${group.id}?t=${Date.now()}`);
            const data = await res.json();
            setLoanRequests(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error('Error fetching loan requests:', error);
        }
    };

    // Aprobar crea el préstamo en el backend (mismas validaciones que "Generar préstamo") y
    // envía al socio el plan de pago; si cambió monto o plazo, antes le explica el cambio.
    const handleApproveLoanRequest = async (request: AdminLoanRequest, form: { amount: number; termMonths: number; note: string }) => {
        try {
            const res = await fetch(`/api/admin/loan-requests/${request.id}/approve`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(loanRequestApprovalPayload(request, form)),
            });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo aprobar la solicitud'));
            toast.success(body?.adjusted ? 'Préstamo aprobado con cambios' : 'Préstamo aprobado');
            await Promise.all([fetchLoanRequests(), fetchLoans(), fetchFees(), fetchLiquidity()]);
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo aprobar la solicitud');
            fetchLoanRequests();
            return false;
        }
    };

    const handleRejectLoanRequest = async (request: AdminLoanRequest, reason: string) => {
        try {
            const res = await fetch(`/api/admin/loan-requests/${request.id}/reject`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(loanRequestRejectionPayload({ reason })),
            });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo rechazar la solicitud'));
            toast.success('Solicitud rechazada');
            await fetchLoanRequests();
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo rechazar la solicitud');
            fetchLoanRequests();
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
            if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), 'No se pudo eliminar el préstamo'));
            toast.success('Préstamo eliminado');
            setLoanToDelete(null);
            fetchLoans();
            fetchFees();
            fetchLiquidity();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo eliminar el préstamo');
        }
    };

    // Fine Calculation logic moved to src/utils/financialUtils.ts

    // Fees By Month Aggregation
    const feesByMonth = useMemo(() => computeFeesByMonth({ currentTime, fees, members: group?.members, groupConfig, loans, stableDayKey }), [fees, stableDayKey, group?.members, loans, groupConfig]);


    // Period Data Logic
    const currentMonthKey = `${selectedMonthDate.getFullYear()}-${String(selectedMonthDate.getMonth() + 1).padStart(2, '0')}`;

    const periodData = useMemo(() => computePeriodData({ currentMonthKey, feesByMonth, members: group?.members }), [group?.members, feesByMonth, currentMonthKey]);

    // Agasajo Carry-Over Logic Removed (Replaced by Reducer Logic)

    // Calculate Global Pending Amount per Member (Total Debt across all months)
    const memberGlobalPending = useMemo(() => computeMemberGlobalPending({ fees, groupConfig, loans, stableDayKey }), [fees, stableDayKey, loans, groupConfig]);

    const sortedMembers = useMemo(() => computeSortedMembers({ feeSearchQuery, memberGlobalPending, periodMembers: periodData.members }), [periodData.members, memberGlobalPending, feeSearchQuery]);


    const navigateMonth = (direction: 'prev' | 'next') => {
        const newDate = new Date(selectedMonthDate);
        const cycleYear = group?.cycle_year ?? newDate.getFullYear();
        newDate.setFullYear(cycleYear, Math.max(0, Math.min(11, newDate.getMonth() + (direction === 'next' ? 1 : -1))), 1);
        setSelectedMonthDate(newDate);
    };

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
        feeSearchQuery, setFeeSearchQuery,
        selectedMonthDate, setSelectedMonthDate,
        showEditDueDateModal, setShowEditDueDateModal,
        newDueDate, setNewDueDate,
        selectedDueDateTypes, setSelectedDueDateTypes,
        updatingDueDate,
        fineExplanation, setFineExplanation,

        // Data & Derived
        periodData,
        sortedMembers,
        currentTime,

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
        handleGenerateFees,
        handleDeleteMonthlyCharges,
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


        // Loans
        loans,
        liquidity,
        loadingLoans,
        handleLoanRequest,
        handleDeleteLoan,
        handleRestructureSuccess,
        loanRequests,
        handleApproveLoanRequest,
        handleRejectLoanRequest,

        navigateMonth,
        router,
        searchParams,
        params,
        showUnifiedConfig, setShowUnifiedConfig
    };
};
