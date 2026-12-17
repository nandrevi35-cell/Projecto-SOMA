import { useMobileAdminShell } from './MobileAdminShell';
import NavIndicator from '@/components/ui/NavIndicator';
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
    X,
    ArrowLeft,
    ScanLine,
    MoreHorizontal
} from 'lucide-react';
import { Coins, Eye, ShieldCheck } from 'lucide-react';
import { useAdminAccess } from '@/context/AdminAccessContext';
import type { LucideIcon } from 'lucide-react';
// Helper object for dynamic usage
const ModuleIcons = { Wallet, AlertCircle, Banknote, Receipt, LayoutDashboard };
import { motion } from '@/components/ui/motion';
import { LiveClockText, useTime } from '@/context/TimeContext';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import TimeConfigModal from './TimeConfigModal';
import AdminChannelDialog from './AdminChannelDialog';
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
    /** Título de la barra superior en el celular (p. ej. el nombre del grupo). */
    mobileTitle?: string;
    mobileSubtitle?: string;
}

export default function AdminSidebar({ collapsed, setCollapsed, enabledModules = [], mobileTitle, mobileSubtitle }: AdminSidebarProps) {
    const nativeShell = useMobileAdminShell();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const currentTab = searchParams.get('tab') || 'overview';
    const { currentTime, isSimulated } = useTime();
    // Administrador de un grupo (docs/admin-de-grupo.md): solo su grupo, el reloj sin
    // cambiarlo y nada de lo que es de toda la plataforma.
    const { mode: accessMode, changeClock } = useAdminAccess();
    const groupAdmin = accessMode === 'group';
    const backHref = groupAdmin ? '/dashboard' : '/admin/groups';
    const backLabel = groupAdmin ? 'Volver a mi panel' : 'Volver a Grupos';
    const [showTimeModal, setShowTimeModal] = useState(false);
    const [showAdminChannel, setShowAdminChannel] = useState(false);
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
    const defaultOrder = ['miembros', 'pagos', 'capital', 'reportes', 'configuracion'];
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
                    const RETIRED_NAV_IDS = ['distribucion', 'aportes', 'prestamos', 'actividad-extra', 'notificaciones', 'suspension', 'responsables'];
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
            <TimeConfigModal isOpen={showTimeModal && changeClock} onClose={() => setShowTimeModal(false)} />
            {showAdminChannel && <AdminChannelDialog onClose={() => setShowAdminChannel(false)} />}

            {/* Celular: barra superior compacta + barra inferior con las secciones (el cajón queda para "Más"). */}
            <div className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-2 border-b border-emerald-800 bg-[#047857] px-2 text-white shadow-sm lg:hidden">
                {isGroupView ? (
                    <button type="button" onClick={() => router.push(backHref)} aria-label={backLabel} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-white active:bg-white/10">
                        <ArrowLeft className="h-5 w-5" />
                    </button>
                ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center"><Shield className="h-5 w-5" aria-hidden="true" /></span>
                )}
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold leading-tight">{mobileTitle || (isGroupView ? 'Grupo' : 'SOMA · Administración')}</p>
                    {(mobileSubtitle || isSimulated) && (
                        <p className="truncate text-xs leading-tight text-emerald-100">
                            {mobileSubtitle}{mobileSubtitle && isSimulated ? ' · ' : ''}{isSimulated && <span className="font-bold text-amber-200">Reloj simulado</span>}
                        </p>
                    )}
                </div>
            </div>
            <MobileBottomNav
                items={isGroupView
                    ? groupNavItems(enabledModules)
                        .filter(item => item.condition !== false)
                        .map(item => ({ key: item.tab, icon: item.icon, label: item.short, active: isGroupTabActive(item.tab, currentTab), onClick: () => navigateTo(`/admin/groups/${currentSlug}?tab=${item.tab}`) }))
                    : [
                        { key: 'users', icon: Users, label: 'Usuarios', active: pathname === '/admin', onClick: () => navigateTo('/admin') },
                        { key: 'groups', icon: PiggyBank, label: 'Grupos', active: pathname === '/admin/groups', onClick: () => navigateTo('/admin/groups') },
                        { key: 'receipts', icon: ScanLine, label: 'Recibos', active: pathname.startsWith('/admin/receipt-review'), onClick: () => navigateTo('/admin/receipt-review') },
                        { key: 'personal', icon: NotebookTabs, label: 'Personal', active: pathname.startsWith('/admin/personal'), onClick: () => navigateTo('/admin/personal') },
                    ]}
                moreOpen={mobileOpen}
                onMore={() => setMobileOpen(true)}
            />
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
                                    {groupAdmin ? 'Administras este grupo' : isGroupView ? 'Vista Detallada' : 'Gestión Global'}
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
                    <button type="button" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-white hover:bg-white/10 lg:hidden"><X className="h-5 w-5" /></button>
                </div>

                {/* Navigation */}
                <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
                    {isGroupView ? (
                        <>
                            {/* GROUP CONTEXT MENU */}
                            <NavItem
                                icon={ChevronLeft}
                                label={backLabel}
                                active={false}
                                collapsed={compact}
                                onClick={() => navigateTo(backHref)}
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
                                        const navItems = Object.fromEntries(groupNavItems(enabledModules).map(item => [item.id, item]));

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
                                                active={isGroupTabActive(item.tab, currentTab)}
                                                collapsed={compact}
                                                onClick={() => navigateTo(`/admin/groups/${currentSlug}?tab=${item.tab}`)}
                                            />
                                        );
                                    })}
                                </SortableContext>
                            </DndContext>

                            <div className={`my-4 border-t border-emerald-600/30 ${compact ? 'mx-2' : ''}`} />
                            {!groupAdmin && <>
                                <NavItem icon={ScanLine} label="Revisar comprobantes" active={false} collapsed={compact} onClick={() => navigateTo('/admin/receipt-review')} />
                                <NavItem icon={NotebookTabs} label="Gestión personal" active={false} collapsed={compact} onClick={() => navigateTo('/admin/personal')} />
                            </>}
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
                                icon={ScanLine}
                                label="Revisar comprobantes"
                                active={pathname.startsWith('/admin/receipt-review')}
                                collapsed={compact}
                                onClick={() => navigateTo('/admin/receipt-review')}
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
                            type="button"
                            disabled={!changeClock}
                            aria-label={changeClock ? undefined : 'Reloj Global: lo cambia el administrador de SOMA'}
                            onClick={() => { if (!changeClock) return; setMobileOpen(false); setShowTimeModal(true); }}
                            className={`w-full disabled:cursor-default disabled:hover:bg-emerald-800/40 bg-emerald-800/40 rounded-xl overflow-hidden border border-emerald-600/30 transition-all hover:bg-emerald-700/50 text-left ${compact ? 'w-10 h-10 flex items-center justify-center p-0' : 'p-4'}`}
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
                                        <LiveClockText />
                                    </div>
                                    <div className="text-[10px] text-emerald-200/80 font-mono">
                                        {mounted ? currentTime.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '---'}
                                    </div>

                                    {/* Hint to click */}
                                    <div className="mt-3 pt-2 border-t border-emerald-600/30 text-[10px] text-emerald-300/60 flex items-center gap-1">
                                        {changeClock ? <><Settings className="w-3 h-3" /> Click para configurar</> : <><Eye className="w-3 h-3" /> Solo lo cambia el administrador de SOMA</>}
                                    </div>
                                </>
                            )}
                        </button>

                        {!groupAdmin && <button
                            type="button"
                            onClick={() => { setMobileOpen(false); setShowAdminChannel(true); }}
                            aria-label="Canal de administración"
                            className={`mt-3 flex items-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-800/40 text-left text-sm font-medium text-emerald-100 transition-all hover:bg-emerald-700/50 ${compact ? 'h-10 w-10 justify-center p-0' : 'min-h-11 w-full px-4 py-3'}`}
                        >
                            <ShieldCheck className={compact ? 'h-5 w-5 text-emerald-200' : 'h-4 w-4'} />
                            {!compact && <span>Canal de administración</span>}
                        </button>}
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

type GroupNavItem = { id: string; icon: LucideIcon; label: string; short: string; tab: string; condition?: boolean };

/** Secciones del grupo: una sola definición para el cajón de escritorio y la barra inferior. */
function groupNavItems(enabledModules: string[]): GroupNavItem[] {
    return [
        { id: 'miembros', icon: Users, label: 'Miembros', short: 'Miembros', tab: 'overview' },
        { id: 'pagos', icon: CreditCard, label: 'Caja', short: 'Caja', tab: 'pagos', condition: enabledModules.some(m => ['fees', 'adminFee', 'loans', 'extraActivity'].includes(m)) },
        // Grupos 2027+: bolsas de capital y ahorro extra (la página agrega el marcador 'capitalBooks').
        { id: 'capital', icon: Coins, label: 'Capital', short: 'Capital', tab: 'capital', condition: enabledModules.includes('capitalBooks') },
        { id: 'reportes', icon: LayoutDashboard, label: 'Reportes', short: 'Reportes', tab: 'reportes', condition: enabledModules.length > 0 },
        { id: 'configuracion', icon: Settings, label: 'Configuración', short: 'Ajustes', tab: 'config' },
    ];
}

function isGroupTabActive(tab: string, currentTab: string) {
    return currentTab === tab || (tab === 'pagos' && currentTab === 'notificaciones') || (tab === 'overview' && currentTab === 'suspension') || (tab === 'reportes' && (currentTab === 'summary' || currentTab === 'distribucion'));
}

type BottomNavItem = { key: string; icon: LucideIcon; label: string; active: boolean; onClick: () => void };

/** Barra inferior del celular: destinos principales a un toque, en la zona del pulgar. */
function MobileBottomNav({ items, moreOpen, onMore }: { items: BottomNavItem[]; moreOpen: boolean; onMore: () => void }) {
    const cell = 'press flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-bold leading-tight focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-emerald-600';
    return (
        <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur lg:hidden">
            <div className="relative mx-auto flex max-w-lg">
                <NavIndicator index={items.findIndex((item) => item.active)} count={items.length + 1} textClass="text-[11px]" />
                {items.map(({ key, icon: Icon, label, active, onClick }) => (
                    <button key={key} type="button" onClick={onClick} aria-current={active ? 'page' : undefined} className={`${cell} relative ${active ? 'text-emerald-700' : 'text-slate-500'}`}>
                        <span className="flex h-7 w-12 items-center justify-center rounded-full"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                        <span className="max-w-full truncate">{label}</span>
                    </button>
                ))}
                <button type="button" onClick={onMore} aria-expanded={moreOpen} aria-controls="admin-navigation" className={`${cell} relative text-slate-500`}>
                    <span className="flex h-7 w-12 items-center justify-center rounded-full"><MoreHorizontal className="h-5 w-5" aria-hidden="true" /></span>
                    <span>Más</span>
                </button>
            </div>
        </nav>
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
