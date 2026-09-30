import { useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useTime } from '@/context/TimeContext';
import {
    RawCharge, enrichAll, computeKpis, savingsSeries, savingsSeriesStacked,
    pendingComposition, conceptBreakdown, buildMatrix, buildLoanViews,
} from '@/lib/memberFinance';

// Hook único del panel de usuario dentro de un grupo. Reúne cargos + préstamos +
// config en una sola llamada (/api/user/groups/details/[slug]/summary) y expone
// todo lo derivado (KPIs, series, matriz, préstamos) ya calculado.
export function useMemberFinance() {
    const params = useParams();
    const router = useRouter();
    const { currentTime } = useTime();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [raw, setRaw] = useState<RawCharge[]>([]);
    const [loans, setLoans] = useState<any[]>([]);
    const [group, setGroup] = useState<any>(null);
    const [groupConfig, setGroupConfig] = useState<any>({});
    const [userId, setUserId] = useState<string | null>(null);
    const [year, setYear] = useState<number>(currentTime.getFullYear());

    useEffect(() => {
        const stored = localStorage.getItem('soma_user');
        if (!stored) { router.push('/login'); return; }
        try { setUserId(JSON.parse(stored).id); } catch { router.push('/login'); }
    }, [router]);

    useEffect(() => {
        if (!userId || !params.slug) return;
        (async () => {
            try {
                const res = await fetch(`/api/user/groups/details/${params.slug}/summary?userId=${userId}`);
                if (!res.ok) throw new Error('No pudimos cargar tu información financiera.');
                const data = await res.json();
                setRaw(data.fees || []);
                setLoans(data.loans || []);
                setGroup(data.group || null);
                setGroupConfig(data.groupConfig || {});
            } catch (e: any) {
                setError(e.message);
            } finally {
                setLoading(false);
            }
        })();
    }, [userId, params.slug]);

    const charges = useMemo(() => enrichAll(raw, groupConfig, currentTime, loans), [raw, groupConfig, currentTime, loans]);
    const kpis = useMemo(() => computeKpis(charges, currentTime), [charges, currentTime]);
    const savings = useMemo(() => savingsSeries(charges), [charges]);
    const savingsStacked = useMemo(() => savingsSeriesStacked(charges), [charges]);
    const composition = useMemo(() => pendingComposition(charges), [charges]);
    const breakdown = useMemo(() => conceptBreakdown(charges), [charges]);
    const years = useMemo(() => group?.cycle_year ? [Number(group.cycle_year)] : [], [group]);
    const matrix = useMemo(() => buildMatrix(charges, year), [charges, year]);
    const loanViews = useMemo(() => buildLoanViews(loans, charges), [loans, charges]);

    useEffect(() => {
        if (years.length) setYear(years[0]);
    }, [years]);

    return {
        slug: params.slug as string,
        loading, error,
        group, groupConfig, currentTime,
        charges, kpis, savings, savingsStacked, composition, breakdown,
        years, year, matrix,
        loanViews,
    };
}
