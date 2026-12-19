"use client";

import React, { useEffect, useState, useCallback } from 'react';
import { Shield, RefreshCw, LogOut, CheckCircle, Clock, Calendar, RotateCcw, X, Save } from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { useRouter } from 'next/navigation';
import UserTable from '@/components/admin/UserTable';
import FamiliesPanel from '@/components/admin/families/FamiliesPanel';
import ProfileRequestsPanel from '@/components/admin/ProfileRequestsPanel';
import DeletionRequestsPanel from '@/components/admin/DeletionRequestsPanel';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import Toast, { ToastType } from '@/components/ui/Toast';
import { useTime } from '@/context/TimeContext';
import AdminSidebar from '@/components/admin/Sidebar';
import { formatMemberName } from '@/lib/memberName';
import { apiErrorMessage, userUpdatePayload } from '@/lib/apiPayloads';

interface UserData {
    id: string;
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    cedula: string;
    email: string;
    telefono: string;
    fecha_nacimiento?: string;
    sexo?: 'F' | 'M' | null;
    whatsapp_verified: boolean;
    is_active: boolean;
    created_at: string;
}

// ==============================
// Settings View Component
// ==============================
interface SettingsViewProps {
    currentTime: Date;
    isSimulated: boolean;
    setTime: (date: Date | null) => Promise<void>;
    showToast: (message: string, type: ToastType) => void;
}

function SettingsView({ currentTime, isSimulated, setTime, showToast }: SettingsViewProps) {
    // Staged values (not applied until user clicks "Apply")
    const [stagedDate, setStagedDate] = useState<string>('');
    const [stagedTime, setStagedTime] = useState<string>('');

    const handleApply = async () => {
        if (!stagedDate) {
            showToast('Selecciona una fecha primero', 'error');
            return;
        }
        const timeStr = stagedTime || '12:00';
        const combined = new Date(`${stagedDate}T${timeStr}:00`);

        if (isNaN(combined.getTime())) {
            showToast('Fecha/hora inválida', 'error');
            return;
        }

        await setTime(combined);
        showToast('Tiempo simulado establecido', 'success');
    };

    const handleReset = async () => {
        await setTime(null);
        setStagedDate('');
        setStagedTime('');
        showToast('Tiempo restaurado a la realidad', 'success');
    };

    return (
        <div className="max-w-2xl mx-auto">
            <h2 className="text-3xl font-bold text-slate-800 mb-6">Configuración del Sistema</h2>

            {/* Time Machine Card */}
            <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200">
                <div className="flex items-center justify-between mb-6">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                            <Clock className="w-5 h-5 text-emerald-600" />
                            Máquina del Tiempo
                        </h3>
                        <p className="text-slate-500 text-sm mt-1">
                            Simula diferentes fechas para pruebas del sistema.
                        </p>
                    </div>
                    {isSimulated && (
                        <span className="text-xs font-bold bg-amber-100 text-amber-700 px-3 py-1.5 rounded-full border border-amber-200 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                            Simulado
                        </span>
                    )}
                </div>

                {/* Current Time Display */}
                <div className="bg-gradient-to-br from-slate-50 to-slate-100 rounded-xl p-6 mb-6 border border-slate-200">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Hora Actual del Sistema</p>
                    <div className="text-4xl font-mono font-bold text-slate-900 tracking-tight">
                        {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </div>
                    <div className="text-base text-slate-600 mt-2">
                        {currentTime.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                    </div>
                </div>

                {/* Manual Date/Time Entry */}
                <div>
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Establecer Fecha y Hora</p>
                    <div className="grid grid-cols-2 gap-4 mb-4">
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1.5">Fecha</label>
                            <input
                                type="date"
                                value={stagedDate}
                                onChange={(e) => setStagedDate(e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-lg px-4 py-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1.5">Hora</label>
                            <input
                                type="time"
                                value={stagedTime}
                                onChange={(e) => setStagedTime(e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-lg px-4 py-3 text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all"
                            />
                        </div>
                    </div>
                    <button
                        onClick={handleApply}
                        disabled={!stagedDate}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold rounded-xl transition-colors shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2"
                    >
                        <Save className="w-4 h-4" />
                        Aplicar Cambios
                    </button>
                    <p className="text-xs text-slate-400 mt-2 text-center">
                        Los cambios afectan a todo el sistema: cálculos de edad, timestamps, etc.
                    </p>
                </div>

                {/* Reset Button */}
                {isSimulated && (
                    <div className="mt-6 pt-6 border-t border-slate-100">
                        <button
                            onClick={handleReset}
                            className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition-colors border border-slate-200 flex items-center justify-center gap-2"
                        >
                            <RotateCcw className="w-4 h-4" />
                            Restaurar Tiempo Real
                        </button>
                    </div>
                )}

                {/* Warning */}
                {isSimulated && (
                    <div className="mt-6 p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
                        <span className="text-amber-500 text-lg">⚠️</span>
                        <p className="text-sm text-amber-800 font-medium">
                            El sistema está funcionando con tiempo simulado. Las edades, fechas de registro y otros cálculos temporales no reflejan la realidad.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
}


// ... (imports remain) ...

// Removed SettingsView (Moved to TimeConfigModal)

export default function AdminPage() {
    return <AdminPageContent />;
}

function AdminPageContent() {
    const router = useRouter();
    // Removed setTime from useTime as it is now handled in Sidebar/Modal
    const { isSimulated } = useTime();
    const [users, setUsers] = useState<UserData[]>([]);
    const [loading, setLoading] = useState(true);
    const [collapsed, setCollapsed] = useState(false);

    // Edit Modal State
    const [editingUser, setEditingUser] = useState<UserData | null>(null);
    const [editForm, setEditForm] = useState<Partial<UserData>>({});
    const [saving, setSaving] = useState(false);

    // Action State
    const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());

    // Confirmation & Toast State
    const [confirmData, setConfirmData] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        type: 'info' | 'error' | 'success';
        action: () => Promise<void>;
    }>({ isOpen: false, title: '', message: '', type: 'info', action: async () => { } });

    const [toast, setToast] = useState<{ message: string | null; type: ToastType }>({ message: null, type: 'success' });

    const showToast = useCallback((message: string, type: ToastType) => setToast({ message, type }), []);
    const clearToast = useCallback(() => setToast({ message: null, type: 'success' }), []);

    useEffect(() => {
        fetchUsers();
    }, []);

    const fetchUsers = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/admin/users');
            if (res.ok) {
                const data = await res.json();
                setUsers(data);
            }
        } catch (error) {
            console.error('Failed to fetch users', error);
        } finally {
            setLoading(false);
        }
    };

    // Actions
    const handleBulkApprove = async (ids: string[]) => {
        setConfirmData({
            isOpen: true,
            title: '¿Aprobar Usuarios?',
            message: `Vas a aprobar acceso a ${ids.length} usuarios seleccionados.`,
            type: 'success',
            action: async () => {
                try {
                    const res = await fetch('/api/admin/bulk-approve', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ids })
                    });
                    if (res.ok) {
                        showToast('Usuarios aprobados correctamente', 'success');
                        fetchUsers();
                        setSelectedUsers(new Set());
                    } else {
                        showToast('Error al aprobar usuarios', 'error');
                    }
                } catch (e) {
                    showToast('Error de conexión', 'error');
                }
                setConfirmData(prev => ({ ...prev, isOpen: false }));
            }
        });
    };

    const handleBulkSuspend = async (ids: string[]) => {
        setConfirmData({
            isOpen: true,
            title: '¿Suspender Usuarios?',
            message: `Estás a punto de suspender a ${ids.length} usuarios.`,
            type: 'error',
            action: async () => {
                try {
                    const res = await fetch('/api/admin/bulk-suspend', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ids })
                    });
                    if (res.ok) {
                        showToast('Usuarios suspendidos', 'success');
                        fetchUsers();
                        setSelectedUsers(new Set());
                    } else {
                        showToast('Error al suspender', 'error');
                    }
                } catch (e) {
                    showToast('Error de conexión', 'error');
                }
                setConfirmData(prev => ({ ...prev, isOpen: false }));
            }
        });
    };

    const handleDeleteUser = async (user: UserData) => {
        setConfirmData({
            isOpen: true,
            title: '¿Eliminar Usuario Permanente?',
            message: `Esta acción no se puede deshacer. Se eliminarán permanentemente los datos de ${formatMemberName(user)}. Si tiene pagos o préstamos registrados no se podrá eliminar: suspéndelo desde su grupo.`,
            type: 'error',
            action: async () => {
                try {
                    const res = await fetch(`/api/admin/users/delete/${user.id}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' }
                    });
                    if (res.ok) {
                        showToast('Usuario eliminado correctamente', 'success');
                        fetchUsers();
                    } else {
                        const data = await res.json();
                        showToast(data.message || 'Error al eliminar usuario', 'error');
                    }
                } catch (e) {
                    showToast('Error de conexión', 'error');
                }
                setConfirmData(prev => ({ ...prev, isOpen: false }));
            }
        });
    };

    // Respaldo de la verificación del número (docs/verificacion-de-whatsapp.md): solo después de
    // ver en el celular de SOMA que «Mi cédula es…» llegó desde el número registrado.
    const handleVerifyWhatsapp = async (user: UserData) => {
        setConfirmData({
            isOpen: true,
            title: '¿Verificar su WhatsApp?',
            message: `Hazlo solo si en el celular de SOMA ves el mensaje «Mi cédula es: ${user.cedula}» enviado desde ${user.telefono || 'su número registrado'}. ${formatMemberName(user)} podrá entrar enseguida. Queda registrado que lo verificaste tú.`,
            type: 'info',
            action: async () => {
                try {
                    const res = await fetch(`/api/admin/users/verify-whatsapp/${user.id}`, { method: 'POST' });
                    if (res.ok) {
                        showToast('WhatsApp verificado: ya puede entrar', 'success');
                        fetchUsers();
                    } else {
                        const data = await res.json().catch(() => ({}));
                        showToast(data.message || 'No se pudo verificar', 'error');
                    }
                } catch {
                    showToast('Error de conexión', 'error');
                }
                setConfirmData(prev => ({ ...prev, isOpen: false }));
            }
        });
    };

    // «Restablecer contraseña» (docs/activacion-de-cuentas.md): vuelve a ser su cédula y, al
    // entrar, el socio crea la suya. Reemplaza al código por WhatsApp.
    const handleResetPassword = async (user: UserData) => {
        setConfirmData({
            isOpen: true,
            title: '¿Restablecer su contraseña?',
            message: `${formatMemberName(user)} entrará con su cédula (${user.cedula}) como usuario y como contraseña, y al entrar tendrá que crear una nueva. Se cerrará su sesión abierta.`,
            type: 'info',
            action: async () => {
                try {
                    const res = await fetch(`/api/admin/users/reset-password/${user.id}`, { method: 'POST' });
                    if (res.ok) {
                        showToast('Listo: ahora entra con su cédula', 'success');
                    } else {
                        const data = await res.json().catch(() => ({}));
                        showToast(data.message || 'No se pudo restablecer', 'error');
                    }
                } catch {
                    showToast('Error de conexión', 'error');
                }
                setConfirmData(prev => ({ ...prev, isOpen: false }));
            }
        });
    };

    const handleBulkDelete = async (ids: string[]) => {
        setConfirmData({
            isOpen: true,
            title: '¿Eliminar Usuarios Permanentemente?',
            message: `Vas a eliminar ${ids.length} usuarios. Esta acción es IRREVERSIBLE. Si alguno tiene pagos o préstamos registrados no se eliminará ninguno: suspéndelos desde su grupo.`,
            type: 'error',
            action: async () => {
                try {
                    const res = await fetch('/api/admin/users/bulk-delete', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ids })
                    });
                    if (res.ok) {
                        showToast('Usuarios eliminados correctamente', 'success');
                        fetchUsers();
                    } else {
                        const data = await res.json();
                        showToast(data.message || 'Error al eliminar usuarios', 'error');
                    }
                } catch (e) {
                    showToast('Error de conexión', 'error');
                }
                setConfirmData(prev => ({ ...prev, isOpen: false }));
            }
        });
    };

    const handleSaveEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingUser) return;
        setSaving(true);
        try {
            const res = await fetch(`/api/admin/users/${editingUser.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(userUpdatePayload({ ...editingUser, ...editForm }))
            });
            if (res.ok) {
                showToast('Usuario actualizado correctamente', 'success');
                fetchUsers();
                setEditingUser(null);
            } else {
                showToast(apiErrorMessage(await res.json().catch(() => null), 'Error al actualizar usuario'), 'error');
            }
        } catch (e) {
            showToast('Error de red', 'error');
        } finally {
            setSaving(false);
        }
    };

    // Computed Stats
    const pendingCount = users.filter(u => !u.is_active).length;
    const activeCount = users.filter(u => u.is_active).length;

    // View State Removed (Single View Mode)

    // Filter State
    const [statusFilter, setStatusFilter] = useState<'pending' | 'active' | null>(null);

    // Apply Filter
    const filteredUsers = users.filter(u => {
        if (statusFilter === 'pending') return !u.is_active;
        if (statusFilter === 'active') return u.is_active;
        return true;
    });

    return (
        <div className="min-h-screen bg-[#f8fafc] flex font-sans">
            {/* Sidebar */}
            <AdminSidebar
                collapsed={collapsed}
                setCollapsed={setCollapsed}
            />

            {/* Main Content */}
            <div data-management-content className={`min-w-0 flex-1 pt-14 pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-all duration-300 lg:pt-0 lg:pb-0 ${collapsed ? 'lg:ml-[80px]' : 'lg:ml-[280px]'}`}>
                <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 2xl:px-12">
                    {/* Header Area */}
                    <div className="mb-4 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
                        <div className="hidden sm:block">
                            <h2 className="text-3xl font-bold text-slate-800 tracking-tight">Gestión de Usuarios</h2>
                            <p className="text-slate-500 mt-1">Administra accesos y verifica cuentas nuevas.</p>
                        </div>
                        <button onClick={fetchUsers} className="flex min-h-11 items-center justify-center gap-2 text-emerald-600 hover:text-emerald-700 bg-emerald-50 px-4 py-2 rounded-lg font-medium transition-colors">
                            <RefreshCw className="w-4 h-4" />
                            <span>Sincronizar</span>
                        </button>
                    </div>

                    {/* Stats Cards */}
                    <div className="grid grid-cols-2 gap-3 mb-4 md:gap-6 md:mb-8">
                        <div
                            onClick={() => setStatusFilter(statusFilter === 'pending' ? null : 'pending')}
                            className={`p-4 md:p-6 rounded-2xl shadow-sm border border-slate-100 flex items-center justify-between group hover:shadow-md transition-all cursor-pointer ${statusFilter === 'pending' ? 'bg-amber-50 ring-2 ring-amber-500 shadow-amber-100' : 'bg-white'}`}
                        >
                            <div>
                                <p className="text-sm font-medium text-slate-500 mb-1">Pendientes</p>
                                <h3 className="text-3xl md:text-4xl font-bold text-slate-900 tracking-tight">{pendingCount}</h3>
                                <p className="text-xs text-amber-600 font-medium mt-1 bg-amber-50 px-2 py-0.5 rounded-full w-fit">Revisión requerida</p>
                            </div>
                            <div className="hidden w-12 h-12 bg-amber-50 rounded-xl md:flex items-center justify-center text-amber-600 group-hover:scale-110 transition-transform">
                                <Clock className="w-6 h-6" />
                            </div>
                        </div>

                        <div
                            onClick={() => setStatusFilter(statusFilter === 'active' ? null : 'active')}
                            className={`p-4 md:p-6 rounded-2xl shadow-sm border border-slate-100 flex items-center justify-between group hover:shadow-md transition-all cursor-pointer ${statusFilter === 'active' ? 'bg-emerald-50 ring-2 ring-emerald-500 shadow-emerald-100' : 'bg-white'}`}
                        >
                            <div>
                                <p className="text-sm font-medium text-slate-500 mb-1">Activos</p>
                                <h3 className="text-3xl md:text-4xl font-bold text-slate-900 tracking-tight">{activeCount}</h3>
                                <p className="text-xs text-emerald-600 font-medium mt-1 bg-emerald-50 px-2 py-0.5 rounded-full w-fit">Verificados</p>
                            </div>
                            <div className="hidden w-12 h-12 bg-emerald-50 rounded-xl md:flex items-center justify-center text-emerald-600 group-hover:scale-110 transition-transform">
                                <CheckCircle className="w-6 h-6" />
                            </div>
                        </div>
                    </div>

                    <ProfileRequestsPanel onApplied={fetchUsers} />
                    <DeletionRequestsPanel onApplied={fetchUsers} />

                    <FamiliesPanel people={users} />

                    {/* Table */}
                    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                        <UserTable
                            users={filteredUsers}
                            onApprove={handleBulkApprove}
                            onSuspend={handleBulkSuspend}
                            onVerifyWhatsapp={handleVerifyWhatsapp}
                            onResetPassword={handleResetPassword}
                            onEdit={(u) => { setEditingUser(u); setEditForm(u); }}
                            onDelete={handleDeleteUser}
                            onBulkDelete={handleBulkDelete}
                            mode="pending"
                            loading={loading}
                        />
                    </div>
                </div>
            </div>

            {/* Modals */}
            <ConfirmationModal
                isOpen={confirmData.isOpen}
                onClose={() => setConfirmData(prev => ({ ...prev, isOpen: false }))}
                onConfirm={confirmData.action}
                title={confirmData.title}
                message={confirmData.message}
                type={confirmData.type}
            />

            <Toast
                message={toast.message}
                type={toast.type}
                onClose={clearToast}
            />

            {/* Edit Modal (Manual implementation) */}
            <AnimatePresence>
                {editingUser && (
                    <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center p-4">
                        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setEditingUser(null)} className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm" />
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0, y: 20 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.95, opacity: 0, y: 20 }}
                            className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden z-10"
                        >
                            <div className="bg-white px-8 py-6 border-b border-slate-100 flex justify-between items-center sticky top-0 z-20">
                                <div>
                                    <h3 className="font-bold text-xl text-slate-900">Editar Usuario</h3>
                                    <p className="text-sm text-slate-500">Actualiza la información del perfil</p>
                                </div>
                                <button onClick={() => setEditingUser(null)} className="w-8 h-8 rounded-full bg-slate-50 flex items-center justify-center hover:bg-slate-100 transition-colors">✕</button>
                            </div>
                            <form onSubmit={handleSaveEdit} className="p-8 space-y-6 max-h-[70vh] overflow-y-auto">
                                <div className="space-y-4">
                                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 border-b pb-2">Información Personal</h4>
                                    <div className="grid grid-cols-2 gap-5">
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700">Primer Nombre</label>
                                            <input className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.first_name || ''} onChange={e => setEditForm({ ...editForm, first_name: e.target.value })} />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700">Segundo Nombre</label>
                                            <input className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.middle_name || ''} onChange={e => setEditForm({ ...editForm, middle_name: e.target.value })} />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700">Primer Apellido</label>
                                            <input className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.last_name || ''} onChange={e => setEditForm({ ...editForm, last_name: e.target.value })} />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700">Segundo Apellido</label>
                                            <input className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.second_last_name || ''} onChange={e => setEditForm({ ...editForm, second_last_name: e.target.value })} />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-5">
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700">Cédula</label>
                                            <input className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.cedula || ''} onChange={e => setEditForm({ ...editForm, cedula: e.target.value })} />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700">Fecha Nacimiento</label>
                                            <input type="date" className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.fecha_nacimiento ? editForm.fecha_nacimiento.split('T')[0] : ''} onChange={e => setEditForm({ ...editForm, fecha_nacimiento: e.target.value })} />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700" htmlFor="edit-sexo">Sexo</label>
                                            <select id="edit-sexo" className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.sexo || ''} onChange={e => setEditForm({ ...editForm, sexo: (e.target.value || null) as 'F' | 'M' | null })}>
                                                <option value="">Sin registrar</option>
                                                <option value="F">Mujer</option>
                                                <option value="M">Hombre</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>

                                <div className="space-y-4 pt-4">
                                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 border-b pb-2">Contacto</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700">Email</label>
                                            <input className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.email || ''} onChange={e => setEditForm({ ...editForm, email: e.target.value })} />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-semibold text-slate-700">Teléfono</label>
                                            <input className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all" value={editForm.telefono || ''} onChange={e => setEditForm({ ...editForm, telefono: e.target.value })} />
                                        </div>
                                    </div>
                                </div>

                                <div className="pt-6 flex gap-3 border-t border-slate-100 mt-6">
                                    <button type="button" onClick={() => setEditingUser(null)} className="flex-1 py-3 text-slate-600 font-bold hover:bg-slate-100 rounded-xl transition-colors">Cancelar</button>
                                    <button type="submit" disabled={saving} className="flex-1 py-3 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition-colors shadow-lg shadow-slate-900/20 disabled:opacity-50 flex items-center justify-center gap-2">
                                        {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Guardar Cambios'}
                                    </button>
                                </div>
                            </form>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
}
