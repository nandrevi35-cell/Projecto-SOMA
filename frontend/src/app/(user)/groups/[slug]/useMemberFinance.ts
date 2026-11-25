import { useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useTime } from '@/context/TimeContext';
import { RawCharge, enrichAll, computeKpis, savingsSeriesStacked, buildLoanViews } from '@/lib/memberFinance';
import { buildDueSummary, buildPaidHistory, buildYearMonths, ecuadorDay } from '@/lib/memberPanel';

// Hook único del panel del socio dentro de un grupo (Inicio, Pagos, Préstamo). Reúne cargos +
// préstamos + config en una sola llamada (/api/user/groups/details/[slug]/summary) y expone
// todo lo derivado ya calculado: ahorro, lo que debe, lo pagado, su año y sus préstamos.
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
    const savingsStacked = useMemo(() => savingsSeriesStacked(charges), [charges]);
    const due = useMemo(() => buildDueSummary(charges), [charges]);
    const paidHistory = useMemo(() => buildPaidHistory(charges), [charges]);
    const year = Number(group?.cycle_year) || currentTime.getFullYear();
    const months = useMemo(() => buildYearMonths(charges, year), [charges, year]);
    const loanViews = useMemo(() => buildLoanViews(loans, charges), [loans, charges]);
    const today = ecuadorDay(currentTime);

    return {
        slug: params.slug as string,
        loading, error,
        group, groupConfig, currentTime, today,
        charges, kpis, savingsStacked, due, paidHistory, year, months,
        loans, loanViews,
    };
}
