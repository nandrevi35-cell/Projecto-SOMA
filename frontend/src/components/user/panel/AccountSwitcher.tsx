"use client";

import { useMemberAccount } from '@/lib/memberAccount';

/**
 * «Mi cuenta / Cuenta 2»: solo aparece si el socio tiene una cuenta adicional en el grupo
 * (docs/cuenta-adicional.md). Cambia lo que muestran Inicio, Pagos y Préstamo.
 */
export default function AccountSwitcher({ slug }: { slug: string | undefined }) {
    const { accounts, selected, select } = useMemberAccount(slug);
    if (accounts.length === 0) return null;
    const options = [{ id: null as string | null, label: 'Mi cuenta' }, ...accounts.map((a) => ({ id: a.id as string | null, label: a.label }))];
    const current = selected?.id ?? null;
    return (
        <div role="radiogroup" aria-label="Cuenta que estás viendo" className="flex gap-1 rounded-full bg-white p-1 shadow-[0_1px_2px_rgba(19,37,26,0.06),0_8px_24px_-12px_rgba(19,37,26,0.18)]">
            {options.map((o) => {
                const active = o.id === current;
                return (
                    <button key={o.id ?? 'own'} type="button" role="radio" aria-checked={active} onClick={() => select(o.id)}
                        className={`press min-h-11 flex-1 rounded-full px-4 text-sm font-bold transition-colors ${active ? 'bg-[#1E4D2B] text-[#F6F5F0]' : 'text-[#4B5A50] hover:bg-[#F1EFE6]'}`}>
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}
