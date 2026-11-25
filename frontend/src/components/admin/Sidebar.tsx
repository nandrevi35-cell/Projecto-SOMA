import { useMobileAdminShell } from './MobileAdminShell';
import React, { useState, useEffect } from 'react';
import {
    Users,
    LogOut,
    Clock,
    ChevronLeft,
    ChevronRight,
    Shield,
    Settings,
    PiggyBank,
    Wallet,
    AlertCircle,
    Banknote,
    Receipt,
    LayoutDashboard,
    GripVertical,
    CreditCard,
    NotebookTabs,
    Menu,
    X
} from 'lucide-react';
// Helper object for dynamic usage
const ModuleIcons = { Wallet, AlertCircle, Banknote, Receipt, LayoutDashboard };
import { motion } from 'framer-motion';
import { useTime } from '@/context/TimeContext';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import TimeConfigModal from './TimeConfigModal';
import { logout } from '@/lib/logout';
import {
    DndContext,
    closestCenter,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    DragEndEvent,
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface AdminSidebarProps {
    collapsed: boolean;
    setCollapsed: (v: boolean) => void;
    enabledModules?: string[];
}

export default function AdminSidebar({ collapsed, setCollapsed, enabledModules = [] }: AdminSidebarProps) {
    const nativeShell = useMobileAdminShell();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const currentTab = searchParams.get('tab') || 'overview';
    const { currentTime, isSimulated } = useTime();
    const [showTimeModal, setShowTimeModal] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const compact = collapsed && !mobileOpen;

    const [mounted, setMounted] = useState(false);

    // Detect if we are in a specific group view (e.g. /admin/groups/some-slug)
    const isGroupView = pathname.startsWith('/admin/groups/') && pathname.split('/').filter(Boolean).length > 2;
    const currentSlug = isGroupView ? pathname.split('/')[3] : '';

    const navigateTo = (url: string) => {
        setMobileOpen(false);
        router.push(url);
    };

    useEffect(() => {
        if (!mobileOpen) return;
        const onEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setMobileOpen(false);
        };
        window.addEventListener('keydown', onEscape);
        return () => window.removeEventListener('keydown', onEscape);
    }, [mobileOpen]);

    // Navigation items order state
    // Aportes/Préstamos/Actividad-Extra dejaron de ser pestañas de nivel superior: ahora
    // se acceden como "Gestionar" desde el hub Caja (tab 'pagos'). Sus rutas siguen vivas.
    const defaultOrder = ['miembros', 'pagos', 'reportes', 'configuracion'];
    const [navOrder, setNavOrder] = useState<string[]>(defaultOrder);

    // Load saved order from localStorage
    useEffect(() => {
        setMounted(true);
        if (isGroupView && currentSlug) {
            const saved = localStorage.getItem(`sidebar-nav-order-${currentSlug}`);
            if (saved) {
                try {
                    const savedOrder = JSON.parse(saved);
                    // Migración: "Resumen General" y "Distribución" se fusionaron en una
                    // sola entrada "Reportes". Se renombra resumen->reportes en su lugar y
                    // se descarta el id viejo distribucion para no dejarlo huérfano.
                    const RETIRED_NAV_IDS = ['distribucion', 'aportes', 'prestamos', 'actividad-extra', 'notificaciones', 'suspension'];
                    const migratedOrder = savedOrder
                        .map((id: string) => (id === 'resumen' ? 'reportes' : id))
                        .filter((id: string) => !RETIRED_NAV_IDS.includes(id));
                    // Merge saved order with default order to include any new items
                    const mergedOrder = [...migratedOrder];
                    defaultOrder.forEach(item => {
                        if (!mergedOrder.includes(item)) {
                            mergedOrder.push(item);
                        }
                    });
                    setNavOrder(mergedOrder);
                    // Save the merged order back to localStorage
                    localStorage.setItem(`sidebar-nav-order-${currentSlug}`, JSON.stringify(mergedOrder));
                } catch (e) {
                    setNavOrder(defaultOrder);
                }
            }
        }
    }, [currentSlug, isGroupView]);

    // Save order to localStorage
    const saveNavOrder = (newOrder: string[]) => {
        setNavOrder(newOrder);
        if (isGroupView && currentSlug) {
            localStorage.setItem(`sidebar-nav-order-${currentSlug}`, JSON.stringify(newOrder));
        }
    };

    // Drag & drop sensors
    const sensors = useSensors(
        useSensor(PointerSensor),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;

        if (over && active.id !== over.id) {
            const oldIndex = navOrder.indexOf(active.id as string);
            const newIndex = navOrder.indexOf(over.id as string);
            const newOrder = arrayMove(navOrder, oldIndex, newIndex);
            saveNavOrder(newOrder);
        }
    };

    if (nativeShell) return <TimeConfigModal isOpen={searchParams.get('mobileAction') === 'clock'} onClose={() => router.replace('/admin')} />;

    return (
        <>
            <TimeConfigModal isOpen={showTimeModal} onClose={() => setShowTimeModal(false)} />

            <div className="fixed inset-x-0 top-0 z-40 flex h-16 items-center gap-3 border-b border-emerald-800 bg-[#047857] px-4 text-white shadow-sm lg:hidden">
                <button type="button" onClick={() => setMobileOpen(true)} aria-label="Abrir menú" aria-expanded={mobileOpen} aria-controls="admin-navigation" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/25 focus-visible:outline-2 focus-visible:outline-white">
                    <Menu className="h-5 w-5" />
                </button>
                <div className="min-w-0"><p className="truncate text-sm font-bold">SOMA · {isGroupView ? 'Grupo' : 'Administración'}</p><p className="truncate text-xs text-emerald-100">{isGroupView ? 'Gestiona el grupo' : 'Panel de control'}</p></div>
            </div>
            {mobileOpen && <button type="button" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-40 bg-slate-950/55 lg:hidden" />}

            <motion.div
                id="admin-navigation"
                animate={{ width: compact ? 80 : 280 }}
                className={`fixed left-0 top-0 z-50 flex h-dvh max-w-[calc(100vw-2rem)] flex-col border-r border-emerald-600/30 bg-[#047857] text-white shadow-2xl transition-transform duration-200 lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : 'max-lg:invisible max-lg:-translate-x-full'}`}
            >
                {/* Header / Logo */}
                <div className="h-20 flex items-center justify-center border-b border-emerald-600/30 relative">
                    {compact ? (
                        <Shield className="w-8 h-8 text-white" />
                    ) : (
                        <div className="flex items-center gap-3">
                            <div className="bg-white/10 p-1.5 rounded-lg backdrop-blur-sm">
                                {isGroupView ? (
                                    <PiggyBank className="w-6 h-6 text-white" />
                                ) : (
                                    <Shield className="w-6 h-6 text-white" />
                                )}
                            </div>
                            <div>
                                <h1 className="font-bold text-lg leading-none tracking-tight">
                                    {isGroupView ? 'GRUPO' : 'SOMA'} <span className="font-light opacity-80">Admin</span>
                                </h1>
                                <p className="text-[10px] text-emerald-200 uppercase tracking-widest font-medium opacity-80 mt-0.5">
                                    {isGroupView ? 'Vista Detallada' : 'Gestión Global'}
                                </p>
                            </div>
                        </div>
                    )}
                    <button
                        onClick={() => setCollapsed(!collapsed)}
                        aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
                        className="absolute -right-3 top-1/2 hidden -translate-y-1/2 rounded-full border border-emerald-100 bg-white p-1 text-emerald-700 shadow-md transition-colors hover:bg-emerald-50 lg:block"
                    >
                        {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronLeft className="w-3 h-3" />}
                    </button>
                    <button type="button" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} className="absolute right-4 top-4 rounded-lg p-2 text-white hover:bg-white/10 lg:hidden"><X className="h-5 w-5" /></button>
                </div>

                {/* Navigation */}
                <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
                    {isGroupView ? (
                        <>
                            {/* GROUP CONTEXT MENU */}
                            <NavItem
                                icon={ChevronLeft}
                                label="Volver a Grupos"
                                active={false}
                                collapsed={compact}
                                onClick={() => navigateTo('/admin/groups')}
                            />

                            <div className={`my-4 border-t border-emerald-600/30 ${compact ? 'mx-2' : ''}`} />

                            {/* Sortable Navigation Items */}
                            <DndContext
                                sensors={sensors}
                                collisionDetection={closestCenter}
                                onDragEnd={handleDragEnd}
                            >
                                <SortableContext
                                    items={navOrder}
                                    strategy={verticalListSortingStrategy}
                                >
                                    {navOrder.map((itemId) => {
                                        // Define navigation items
                                        const navItems: Record<string, { icon: any; label: string; tab: string; condition?: boolean }> = {
                                            'miembros': { icon: Users, label: 'Miembros', tab: 'overview' },
                                            'configuracion': { icon: Settings, label: 'Configuración', tab: 'config' },
                                            'reportes': { icon: LayoutDashboard, label: 'Reportes', tab: 'reportes', condition: enabledModules.length > 0 },
                                            'pagos': { icon: CreditCard, label: 'Caja', tab: 'pagos', condition: enabledModules.some(m => ['fees', 'adminFee', 'loans', 'extraActivity'].includes(m)) },
                                        };

                                        const item = navItems[itemId];

                                        // Skip if item doesn't exist or condition is false
                                        if (!item || (item.condition !== undefined && !item.condition)) {
                                            return null;
                                        }

                                        return (
                                            <SortableNavItem
                                                key={itemId}
                                                id={itemId}
                                                icon={item.icon}
                                                label={item.label}
                                                active={currentTab === item.tab || (item.tab === 'pagos' && currentTab === 'notificaciones') || (item.tab === 'overview' && currentTab === 'suspension')}
                                                collapsed={compact}
                                                onClick={() => navigateTo(`/admin/groups/${currentSlug}?tab=${item.tab}`)}
                                            />
                                        );
                                    })}
                                </SortableContext>
                            </DndContext>

                        </>
                    ) : (
                        <>
                            {/* GLOBAL ADMIN MENU */}
                            <NavItem
                                icon={Users}
                                label="Usuarios"
                                active={pathname === '/admin'}
                                collapsed={compact}
                                onClick={() => navigateTo('/admin')}
                            />
                            <NavItem
                                icon={PiggyBank}
                                label="Grupos Ahorro"
                                active={pathname === '/admin/groups'}
                                collapsed={compact}
                                onClick={() => navigateTo('/admin/groups')}
                            />
                            <NavItem
                                icon={NotebookTabs}
                                label="Gestión personal"
                                active={pathname.startsWith('/admin/personal')}
                                collapsed={compact}
                                onClick={() => navigateTo('/admin/personal')}
                            />
                        </>
                    )}

                    {/* Time Display Widget (Display Only - Click to Configure) */}
                    <div className={`mt-8 ${compact ? 'flex justify-center' : ''}`}>
                        {!compact && (
                            <div className="text-xs font-bold text-emerald-200 uppercase tracking-wider mb-3 px-3">
                                Sistema
                            </div>
                        )}

                        <button
                            onClick={() => { setMobileOpen(false); setShowTimeModal(true); }}
                            className={`w-full bg-emerald-800/40 rounded-xl overflow-hidden border border-emerald-600/30 transition-all hover:bg-emerald-700/50 text-left ${compact ? 'w-10 h-10 flex items-center justify-center p-0' : 'p-4'}`}
                        >
                            {compact ? (
                                <Clock className="w-5 h-5 text-emerald-200" />
                            ) : (
                                <>
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2 text-emerald-100 font-medium text-sm">
                                            <Clock className="w-4 h-4" />
                                            <span>Reloj Global</span>
                                        </div>
                                        {isSimulated && (
                                            <span className="text-[9px] font-bold bg-amber-500 text-amber-950 px-1.5 py-0.5 rounded-full uppercase tracking-wider">
                                                Simulado
                                            </span>
                                        )}
                                    </div>

                                    <div className="text-xl font-mono font-bold text-white mb-1 tracking-tight">
                                        {mounted ? currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--:--'}
                                    </div>
                                    <div className="text-[10px] text-emerald-200/80 font-mono">
                                        {mounted ? currentTime.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '---'}
                                    </div>

                                    {/* Hint to click */}
                                    <div className="mt-3 pt-2 border-t border-emerald-600/30 text-[10px] text-emerald-300/60 flex items-center gap-1">
                                        <Settings className="w-3 h-3" />
                                        Click para configurar
                                    </div>
                                </>
                            )}
                        </button>
                    </div>
                </nav>

                {/* Footer / Logout */}
                <div className="p-4 border-t border-emerald-600/30 bg-emerald-800/20">
                    <button
                        onClick={() => { setMobileOpen(false); void logout(); }}
                        className={`flex items-center gap-3 w-full text-emerald-100 hover:text-white hover:bg-emerald-700/50 p-2 rounded-lg transition-colors ${compact ? 'justify-center' : ''}`}
                    >
                        <LogOut className="w-5 h-5" />
                        {!compact && <span className="font-medium text-sm">Cerrar Sesión</span>}
                    </button>
                </div>
            </motion.div>
        </>
    );
}

function NavItem({ icon: Icon, label, active, collapsed, onClick }: { icon: any, label: string, active?: boolean, collapsed: boolean, onClick?: () => void }) {
    return (
        <button
            onClick={onClick}
            className={`flex items-center gap-3 w-full p-3 rounded-xl transition-all duration-200 ${active ? 'bg-white text-[#047857] shadow-lg font-bold' : 'text-emerald-100 hover:bg-emerald-700/50 hover:text-white'} ${collapsed ? 'justify-center' : ''}`}
        >
            <Icon className={`w-5 h-5 ${active ? 'fill-current' : ''}`} />
            {!collapsed && <span>{label}</span>}
        </button>
    );
}

function SortableNavItem({
    id,
    icon: Icon,
    label,
    active,
    collapsed,
    onClick
}: {
    id: string;
    icon: any;
    label: string;
    active?: boolean;
    collapsed: boolean;
    onClick?: () => void;
}) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    return (
        <div ref={setNodeRef} style={style} className="relative group">
            <button
                onClick={onClick}
                className={`flex items-center gap-3 w-full p-3 rounded-xl transition-all duration-200 ${active ? 'bg-white text-[#047857] shadow-lg font-bold' : 'text-emerald-100 hover:bg-emerald-700/50 hover:text-white'} ${collapsed ? 'justify-center' : ''}`}
            >
                {!collapsed && (
                    <div
                        {...attributes}
                        {...listeners}
                        className="cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100 transition-opacity -ml-1 mr-1"
                    >
                        <GripVertical className="w-4 h-4" />
                    </div>
                )}
                <Icon className={`w-5 h-5 ${active ? 'fill-current' : ''}`} />
                {!collapsed && <span className="flex-1 text-left">{label}</span>}
            </button>
        </div>
    );
}
