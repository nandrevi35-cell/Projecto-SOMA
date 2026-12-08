import { toast } from 'sonner';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { PartyPopper, Plus, History as HistoryIcon } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import ConceptModalShell from './annual/ConceptModalShell';
import AnnualMatrix from './annual/AnnualMatrix';
import CreateActivityModal from './CreateActivityModal';
import ActivityHistoryModal from './ActivityHistoryModal';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { ActivityAssignment, ExtraActivity } from './annual/activityTypes';
import { useNow } from '@/context/TimeContext';

interface ActividadAnnualModalProps {
    cycleYear?: number;
    isOpen: boolean;
    onClose: () => void;
    groupId: string;
    slug: string;
    members: any[];
    fees: Fee[];
    groupConfig: any;
    currentTime: Date;
    getAvatarColor: (first: string, last: string) => string;
    onSelectMember: (memberId: string) => void;
    /** Refresca los datos del padre (fees) tras crear/editar/eliminar una actividad. */
    onDataChanged: () => void;
}

const ACTIVIDAD_TYPES = ['extra_activity'];

export default function ActividadAnnualModal({
    isOpen, onClose, groupId, slug, members, fees, groupConfig, currentTime, cycleYear, getAvatarColor, onSelectMember, onDataChanged,
}: ActividadAnnualModalProps) {
    const now = useNow();
    const [activities, setActivities] = useState<ExtraActivity[]>([]);
    const [capitalDisponible, setCapitalDisponible] = useState(0);
    const [showCreate, setShowCreate] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [editingActivity, setEditingActivity] = useState<ExtraActivity | null>(null);
    const [activityToDelete, setActivityToDelete] = useState<{ id: string; name: string } | null>(null);
    const [saving, setSaving] = useState(false);

    const currentMonthKey = useMemo(() => {
        const now = currentTime || new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }, [currentTime]);

    const fetchCapital = useCallback(async () => {
        if (!groupId) return;
        try {
            const res = await fetch(`/api/admin/charges/group/${groupId}/metrics/${currentMonthKey}`);
            if (res.ok) {
                const data = await res.json();
                setCapitalDisponible(data?.global?.physicalCash ?? data?.global?.availableLiquidity ?? 0);
            }
        } catch (e) { console.error('Error fetching capital:', e); }
    }, [groupId, currentMonthKey]);

    const fetchActivities = useCallback(async () => {
        if (!groupId) return;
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

    // Solo carga data de gestión cuando el modal está abierto.
    useEffect(() => {
        if (isOpen) { fetchActivities(); fetchCapital(); }
    }, [isOpen, fetchActivities, fetchCapital]);

    const refreshAll = async () => {
        await fetchActivities();
        await fetchCapital();
        onDataChanged();
    };

    const handleCreateActivity = async (data: { name: string; unitLabel: string; termMonths: number; paymentDeadlineDay: number; investmentCost: number; assignments: ActivityAssignment[] }) => {
        setSaving(true);
        try {
            const res = await fetch('/api/admin/extra-activities', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ groupId, ...data, simulatedDate: now().toISOString() }),
            });
            if (res.ok) { await refreshAll(); setShowCreate(false); }
            else { const error = await res.json(); toast.error(error.error || error.message || 'No se pudo crear la actividad'); }
        } catch (e) { console.error('Error creating activity:', e); }
        finally { setSaving(false); }
    };

    const handleUpdateActivity = async (data: { name: string; unitLabel: string; termMonths: number; paymentDeadlineDay: number; investmentCost: number; assignments: ActivityAssignment[] }) => {
        if (!editingActivity) return;
        setSaving(true);
        try {
            const res = await fetch(`/api/admin/extra-activities/${editingActivity.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ groupId, ...data, simulatedDate: now().toISOString() }),
            });
            if (res.ok) { await refreshAll(); setEditingActivity(null); }
            else { const error = await res.json(); toast.error(error.error || error.message || 'No se pudo actualizar la actividad'); }
        } catch (e) { console.error('Error updating activity:', e); }
        finally { setSaving(false); }
    };

    const handleDeleteActivity = async (activityId: string) => {
        try {
            const res = await fetch(`/api/admin/extra-activities/${activityId}`, { method: 'DELETE' });
            if (res.ok) { await refreshAll(); setActivityToDelete(null); }
        } catch (e) { console.error('Error deleting activity:', e); }
    };

    const actions = (
        <>
            <button
                onClick={() => setShowHistory(true)}
                className="flex items-center gap-2 bg-white text-slate-700 border border-slate-200 px-4 py-2 rounded-xl font-bold text-sm hover:bg-slate-50 transition-all active:scale-95"
            >
                <HistoryIcon className="w-4 h-4 text-slate-400" /> Historial
            </button>
            <button
                disabled={!groupConfig.extraActivity?.enabled}
                onClick={() => setShowCreate(true)}
                className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-4 py-2 rounded-xl font-bold text-sm shadow-sm transition-all active:scale-95"
            >
                <Plus className="w-4 h-4" /> Crear actividad
            </button>
        </>
    );

    return (
        <>
            <ConceptModalShell
                isOpen={isOpen}
                onClose={onClose}
                title="Actividad Extra — Vista Anual"
                subtitle="Cobros de actividades (ventas, rifas) por miembro a lo largo del año"
                icon={<PartyPopper className="w-6 h-6" />}
                actions={actions}
            >
                <AnnualMatrix
                    cycleYear={cycleYear}
                    members={members}
                    fees={fees}
                    chargeTypes={ACTIVIDAD_TYPES}
                    conceptLabel="Actividad Extra"
                    groupConfig={groupConfig}
                    currentTime={currentTime}
                    getAvatarColor={getAvatarColor}
                    onSelectMember={onSelectMember}
                />
            </ConceptModalShell>

            {(showCreate || editingActivity) && (
                <CreateActivityModal
                    members={members}
                    currentTime={currentTime}
                    capitalDisponible={capitalDisponible}
                    getAvatarColor={getAvatarColor}
                    onClose={() => { setShowCreate(false); setEditingActivity(null); }}
                    onCreate={editingActivity ? handleUpdateActivity : handleCreateActivity}
                    saving={saving}
                    editingActivity={editingActivity}
                    groupId={groupId}
                />
            )}

            <ActivityHistoryModal
                isOpen={showHistory}
                onClose={() => setShowHistory(false)}
                activities={activities}
                onEdit={(activity) => setEditingActivity(activity)}
                onDelete={(target) => setActivityToDelete(target)}
            />

            {activityToDelete && (
                <ConfirmationModal
                    isOpen={true}
                    onClose={() => setActivityToDelete(null)}
                    onConfirm={() => handleDeleteActivity(activityToDelete.id)}
                    title="Archivar actividad"
                    message={`¿Archivar "${activityToDelete.name}"? Sus cargos, pagos e historial se conservarán.`}
                    confirmText="Archivar"
                    cancelText="Cancelar"
                    type="danger"
                />
            )}
        </>
    );
}
