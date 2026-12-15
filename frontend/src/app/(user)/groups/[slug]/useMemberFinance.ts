import { useEffect, useMemo, useState } from 'react';
import { useCachedResource } from '@/lib/memoryCache';
import { useParams, useRouter } from 'next/navigation';
import { useTime } from '@/context/TimeContext';
import { RawCharge, enrichAll, computeKpis, savingsSeriesStacked, buildLoanViews } from '@/lib/memberFinance';
import { useMemberAccount } from '@/lib/memberAccount';
import { buildDueSummary, buildPaidHistory, buildYearMonths, ecuadorDay, savingsGoal, fineGrowthPerDay } from '@/lib/memberPanel';

// Hook único del panel del socio dentro de un grupo (Inicio, Pagos, Préstamo). Reúne cargos +
// préstamos + config en una sola llamada (/api/user/groups/details/[slug]/summary) y expone
// todo lo derivado ya calculado: ahorro, lo que debe, lo pagado, su año y sus préstamos.
interface MemberSummary {
    fees?: RawCharge[];
    loans?: any[];
    group?: any;
    groupConfig?: any;
}

function readUser(): { id: string | null; firstName: string } {
    if (typeof window === 'undefined') return { id: null, firstName: '' };
    try {
        const u = JSON.parse(localStorage.getItem('soma_user') || 'null');
        const first = String(u?.first_name || '').trim().split(/\s+/)[0] || '';
        return { id: u?.id ?? null, firstName: first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : '' };
    } catch { return { id: null, firstName: '' }; }
}

export function useMemberFinance() {
    const params = useParams();
    const router = useRouter();
    const { currentTime } = useTime();

    // El socio se lee de localStorage al montar (en el servidor no existe: ahí no hay caché).
    const [{ id: ownId, firstName: ownFirstName }] = useState(() => readUser());
    useEffect(() => {
        if (!ownId) router.push('/login');
    }, [ownId, router]);
    // Su cuenta adicional, si la eligió (docs/cuenta-adicional.md): mismas pantallas, otros datos.
    const account = useMemberAccount(params.slug as string | undefined);
    const userId = account.selected?.id ?? ownId;
    const firstName = account.selected?.label ?? ownFirstName;

    // Caché en memoria: al volver a esta sección (o pasar a otra) los datos aparecen al
    // instante y se refrescan por detrás. Ver lib/memoryCache.ts.
    const key = userId && params.slug ? `summary:${params.slug}:${userId}` : null;
    const resource = useCachedResource<MemberSummary>(key, async () => {
        const res = await fetch(`/api/user/groups/details/${params.slug}/summary?userId=${userId}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('No pudimos cargar tu información financiera.');
        return res.json();
    });
    const raw = useMemo(() => resource.data?.fees ?? [], [resource.data]);
    const loans = useMemo(() => resource.data?.loans ?? [], [resource.data]);
    const group = resource.data?.group ?? null;
    const groupConfig = useMemo(() => resource.data?.groupConfig ?? {}, [resource.data]);
    const loading = resource.loading;
    const error = resource.data ? '' : resource.error;

    const charges = useMemo(() => enrichAll(raw, groupConfig, currentTime, loans), [raw, groupConfig, currentTime, loans]);
    const kpis = useMemo(() => computeKpis(charges, currentTime), [charges, currentTime]);
    const savingsStacked = useMemo(() => savingsSeriesStacked(charges), [charges]);
    const due = useMemo(() => buildDueSummary(charges), [charges]);
    const paidHistory = useMemo(() => buildPaidHistory(charges), [charges]);
    const year = Number(group?.cycle_year) || currentTime.getFullYear();
    const months = useMemo(() => buildYearMonths(charges, year), [charges, year]);
    const loanViews = useMemo(() => buildLoanViews(loans, charges), [loans, charges]);
    const today = ecuadorDay(currentTime);
    const goal = useMemo(() => savingsGoal(charges), [charges]);
    // Cuánto sube mañana la multa de lo atrasado: misma fórmula, un día después.
    const fineGrowth = useMemo(
        () => fineGrowthPerDay(charges, (moment) => enrichAll(raw, groupConfig, moment, loans), currentTime),
        [charges, raw, groupConfig, loans, currentTime],
    );

    return {
        slug: params.slug as string,
        firstName,
        /** La cuenta adicional que está mirando (null = la suya). */
        extraAccount: account.selected,
        loading, error,
        group, groupConfig, currentTime, today,
        charges, kpis, savingsStacked, due, paidHistory, year, months, goal, fineGrowth,
        loans, loanViews,
    };
}
