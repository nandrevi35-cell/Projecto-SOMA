'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/apiPayloads';
import type { AdminWithdrawal, GroupBooksResponse } from '@/lib/capitalBooks';
import { DotTexture, heroClass } from '@/components/capital/visuals';
import CapitalOverview from './CapitalOverview';
import ExtraSavingsPanel, { type DepositRow, type ExtraSavingsSettings } from './ExtraSavingsPanel';

interface CapitalData {
    books: GroupBooksResponse;
    settings: ExtraSavingsSettings | null;
    withdrawals: AdminWithdrawal[];
    deposits: DepositRow[];
}

async function getJson<T>(url: string, fallback: string): Promise<T> {
    const res = await fetch(url, { cache: 'no-store' });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(apiErrorMessage(body, fallback));
    return body as T;
}

async function fetchCapital(groupId: string): Promise<CapitalData> {
    const books = await getJson<GroupBooksResponse>(`/api/admin/capital/group/${groupId}`, 'No se pudo cargar el capital del grupo');
    if (!books.enabled) return { books, settings: null, withdrawals: [], deposits: [] };
    const [settings, withdrawals, deposits] = await Promise.all([
        getJson<ExtraSavingsSettings>(`/api/admin/extra-savings/group/${groupId}/settings`, 'No se pudieron cargar los ajustes'),
        getJson<AdminWithdrawal[]>(`/api/admin/extra-savings/group/${groupId}/withdrawals`, 'No se pudieron cargar los retiros'),
        getJson<DepositRow[]>(`/api/admin/extra-savings/group/${groupId}/deposits`, 'No se pudieron cargar los depósitos'),
    ]);
    return { books, settings, withdrawals, deposits };
}

/**
 * Pestaña "Capital" de los grupos con bolsas de capital (docs/ahorro-extra.md): bolsas de capital, dinero afuera
 * y ahorro extra. Trae sus propios datos (como GeneralSummaryTab) y se refresca tras cada acción.
 */
export default function CapitalTab({ groupId }: { groupId: string }) {
    const [data, setData] = useState<CapitalData | null>(null);
    const [error, setError] = useState('');
    const [version, setVersion] = useState(0);
    const reload = useCallback(() => setVersion((v) => v + 1), []);

    useEffect(() => {
        let alive = true;
        fetchCapital(groupId)
            .then((next) => { if (alive) { setData(next); setError(''); } })
            .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : 'No se pudo cargar el capital del grupo'); });
        return () => { alive = false; };
    }, [groupId, version]);

    if (error) return <p role="alert" className="rounded-3xl bg-[#FCE8EC] p-5 text-sm font-semibold text-[#7F1730]">{error}</p>;
    if (!data) return (
        <div className="space-y-4" aria-busy="true">
            <div className="h-72 animate-pulse rounded-[28px] bg-[#1E4D2B]/20" />
            <div className="h-56 animate-pulse rounded-[26px] bg-white" />
        </div>
    );
    if (!data.books.enabled) {
        return (
            <section className={`${heroClass} bg-[#1E4D2B] p-6`}>
                <DotTexture />
                <p className="relative text-xs font-bold uppercase tracking-[0.08em] text-[#C9A24A]">Capital del grupo</p>
                <h1 className="relative mt-1 font-display text-3xl font-extrabold">Este grupo no usa bolsas de capital</h1>
                <p className="relative mt-2 max-w-xl text-sm text-[#D9E5DC]">Con las bolsas, cada préstamo y actividad se financia con las bolsas de cuota, agasajo y ahorro extra, y cada socio ve cuánto ganó su dinero. Este grupo cierra como siempre. Se activan en Configuración → “Bolsas de capital”, antes del primer préstamo, actividad o depósito de ahorro extra.</p>
            </section>
        );
    }
    return (
        <div className="space-y-8 text-[#13251A]">
            <header className="flex flex-col gap-1">
                <h1 className="font-display text-3xl font-extrabold tracking-tight">Capital del grupo</h1>
                <p className="text-sm text-[#4B5A50]">De quién es el dinero de la caja, en qué está trabajando y cuánto ha ganado cada bolsa.</p>
            </header>
            <CapitalOverview books={data.books} onChanged={reload} />
            {data.settings && (
                <div className="space-y-4">
                    <h2 className="font-display text-2xl font-extrabold tracking-tight">Ahorro extra</h2>
                    <ExtraSavingsPanel groupId={groupId} books={data.books} settings={data.settings} withdrawals={data.withdrawals} deposits={data.deposits} onChanged={reload} />
                </div>
            )}
        </div>
    );
}
