"use client";

import { useEffect, useState } from 'react';
import { avatarSrc, isAvatarId } from '@/lib/profile';
import { storedUserFrom, type StoredUser } from '@/lib/loginResponse';

/** El avatar del socio: el de la galería si eligió uno, si no sus iniciales sobre verde bosque. */
export function MemberAvatar({ avatar, initials, size = 40, className = '' }: { avatar?: string | null; initials: string; size?: number; className?: string }) {
    const style = { width: size, height: size };
    if (isAvatarId(avatar)) {
        // eslint-disable-next-line @next/next/no-img-element
        return <img src={avatarSrc(avatar)} alt="" aria-hidden="true" width={size} height={size} style={style} className={`shrink-0 rounded-full ${className}`} />;
    }
    return (
        <span aria-hidden="true" style={{ ...style, fontSize: Math.round(size * 0.38) }} className={`flex shrink-0 items-center justify-center rounded-full bg-[#C9A24A] font-display font-extrabold text-[#13251A] ${className}`}>
            {initials}
        </span>
    );
}

export const STORED_USER_EVENT = 'soma-user';

/** Lo que el navegador sabe del socio (`localStorage.soma_user`), al día cuando cambia el perfil. */
export function useStoredUser(): StoredUser | null {
    const [user, setUser] = useState<StoredUser | null>(null);
    useEffect(() => {
        const read = () => {
            try { setUser(storedUserFrom(JSON.parse(localStorage.getItem('soma_user') || 'null'))); } catch { setUser(null); }
        };
        read();
        window.addEventListener(STORED_USER_EVENT, read);
        window.addEventListener('storage', read);
        return () => { window.removeEventListener(STORED_USER_EVENT, read); window.removeEventListener('storage', read); };
    }, []);
    return user;
}

/** Guarda el apodo y el avatar nuevos para el saludo y la barra, sin volver a entrar. */
export function rememberProfile(patch: { nickname?: string | null; avatar?: string | null }) {
    try {
        const current = storedUserFrom(JSON.parse(localStorage.getItem('soma_user') || 'null'));
        if (!current) return;
        localStorage.setItem('soma_user', JSON.stringify({ ...current, ...patch }));
        window.dispatchEvent(new Event(STORED_USER_EVENT));
    } catch { /* sin almacenamiento */ }
}

/** Iniciales a partir de lo guardado (apodo o primer nombre). */
export const storedInitials = (user: StoredUser | null) => ((user?.nickname || user?.first_name || 'S').trim()[0] || 'S').toUpperCase();
