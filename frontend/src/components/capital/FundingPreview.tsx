'use client';

import { useEffect, useMemo, useState } from 'react';
import { BUCKET_STYLE, money, type FundingBucket, type FundingPreview as Preview } from '@/lib/capitalBooks';

const ORDER: FundingBucket[] = ['extra', 'agasajo', 'fee', 'soma'];

/**
 * Antes de crear un préstamo o una actividad (grupos 2027+): de qué bolsas sale el dinero y
 * cuánto pone cada socio. Es la misma regla que aplicará el backend al guardar; aquí no escribe
 * nada. `interestTotal` (opcional) muestra cuánto interés volvería a cada bolsa.
 */
export default function FundingPreview({ groupId, amount, interestTotal, label = 'préstamo' }: {
    groupId: string;
    amount: number;
    interestTotal?: number;
    label?: string;
}) {
    const [data, setData] = useState<Preview | null>(null);
    const [error, setError] = useState('');
    const valid = Number.isFinite(amount) && amount > 0;

    useEffect(() => {
        if (!valid) { setData(null); return; }
        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            try {
                const res = await fetch(`/api/admin/capital/group/${groupId}/funding-preview?amount=${amount.toFixed(2)}`, { cache: 'no-store', signal: controller.signal });
                const body = await res.json().catch(() => null);
                if (!res.ok) throw new Error('No se pudo calcular de dónde sale');
                setData(body as Preview);
                setError('');
            } catch (e) {
                if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudo calcular de dónde sale');
            }
        }, 300);
        return () => { controller.abort(); window.clearTimeout(timer); };
    }, [groupId, amount, valid]);

    const buckets = useMemo(() => {
        if (!data?.byBucket) return [];
        return ORDER.map((b) => ({ bucket: b, amount: data.byBucket?.[b] ?? 0, percent: data.percents?.[b] ?? 0 })).filter((b) => b.amount > 0);
    }, [data]);

    if (!valid || (data && !data.enabled)) return null;
    return (
        <section className="@container rounded-[22px] bg-[#F6F5F0] p-4 text-[#13251A]" aria-live="polite">
            <h4 className="font-display text-lg font-extrabold">De dónde sale el {label}</h4>
            <p className="mt-0.5 text-xs text-[#4B5A50]">Cada socio pone según lo que tiene libre; estos porcentajes repartirán todo lo que se cobre.</p>
            {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#9F1239]">{error}</p>}
            {!data && !error && <div className="mt-3 h-9 animate-pulse rounded-xl bg-[#E4E1D6]" />}
            {data && (
                <>
                    <div className="mt-3 flex h-9 overflow-hidden rounded-xl text-xs font-extrabold text-white">
                        {buckets.map((b) => (
                            <span key={b.bucket} className="flex items-center justify-center" style={{ width: `${b.percent}%`, background: BUCKET_STYLE[b.bucket].color }}>{b.percent >= 12 ? `${Math.round(b.percent * 10) / 10} %` : ''}</span>
                        ))}
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-3 @lg:grid-cols-3">
                        {buckets.map((b) => {
                            const rows = data.rows.filter((r) => r.bucket === b.bucket);
                            const back = interestTotal ? (interestTotal * b.amount) / data.amount : 0;
                            return (
                                <div key={b.bucket} className="rounded-2xl bg-white p-3">
                                    <p className="flex items-center gap-2 text-xs font-bold" style={{ color: BUCKET_STYLE[b.bucket].text }}><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: BUCKET_STYLE[b.bucket].color }} />{BUCKET_STYLE[b.bucket].label}</p>
                                    <p className="font-display text-xl font-extrabold">{money(b.amount)}</p>
                                    {back > 0 && <p className="text-xs font-bold text-[#7A5B12]">vuelve +{money(back)} de interés</p>}
                                    <ul className="mt-2 flex flex-col gap-1">
                                        {rows.map((r) => (
                                            <li key={`${r.bucket}-${r.userId ?? 'soma'}`} className="flex justify-between gap-2 text-xs">
                                                <span className="truncate capitalize">{r.name.toLowerCase()}</span><span className="font-bold">{money(r.amount)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            );
                        })}
                    </div>
                    {(data.byBucket?.soma ?? 0) > 0 && <p className="mt-3 rounded-2xl bg-[#F5ECD3] p-3 text-xs text-[#5B430C]">Las bolsas no alcanzan: el Fondo SOMA pone {money(data.byBucket?.soma ?? 0)}.</p>}
                </>
            )}
        </section>
    );
}
