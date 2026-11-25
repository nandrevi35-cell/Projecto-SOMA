import { Home, Wallet, Landmark, Users, type LucideIcon } from 'lucide-react';

export interface MemberSection {
    key: 'inicio' | 'pagos' | 'prestamo' | 'grupo';
    name: string;
    path: string;
    icon: LucideIcon;
}

/** Las 4 secciones del socio dentro de un grupo: una sola lista para la barra inferior y la lateral. */
export function memberSections(slug: string): MemberSection[] {
    const base = `/groups/${slug}`;
    return [
        { key: 'inicio', name: 'Inicio', path: base, icon: Home },
        { key: 'pagos', name: 'Pagos', path: `${base}/pagos`, icon: Wallet },
        { key: 'prestamo', name: 'Préstamo', path: `${base}/prestamo`, icon: Landmark },
        { key: 'grupo', name: 'Grupo', path: `${base}/miembros`, icon: Users },
    ];
}

export function isSectionActive(section: MemberSection, pathname: string): boolean {
    return section.key === 'inicio' ? pathname === section.path : pathname === section.path || pathname.startsWith(`${section.path}/`);
}
