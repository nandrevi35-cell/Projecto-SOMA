'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Briefcase, ChevronDown, Undo2, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { adminFeePayoutConfigBody, apiErrorMessage } from '@/lib/apiPayloads';
import {
    backfillMonths,
    backfillWarning,
    cycleMonths,
    defaultSince,
    deliveredTotal,
    itemState,
    nextCutDay,
    payoutOutstanding,
    payoutSegments,
    periodLabel,
    type AdminFeePayout,
    type AdminFeePayoutOverview,
    type PayoutSegment,
} from '@/lib/adminFeePayouts';
import { EffectRow, GoldSwitch, SettingHero, SettingNote, SettingPanel, fieldClass, primaryButtonClass } from '../config/brand';
import { somaConfirm } from '@/components/ui/SomaDialog';

const moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const fmt = (n: number) => moneyFmt.format(n);
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dayLabel = (ymd: string | null) => (ymd ? `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}` : '—');

// Colores de la paleta de conceptos (lib/memberFinance CONCEPTS): gestión, cuota y el oro de marca.
const SEGMENT_COLOR: Record<PayoutSegment['key'], string> = { paid: '#0F8FA6', savings: '#2E7D4F', fund: '#C9A24A' };

/** Dispara el refresco del Resumen y del estado de cuenta cuando cambia una liquidación. */
const notifyChanged = () => window.dispatchEvent(new Event('admin-fee-payouts-changed'));

function SegmentBar({ payout }: { payout: AdminFeePayout }) {
    const segments = payoutSegments(payout);
    return (
        <div>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#EEF1EE]" role="img"
                aria-label={segments.map((s) => `${s.label}: ${fmt(s.amount)}`).join(', ')}>
                {segments.map((s) => (
                    <span key={s.key} className="grow-in h-full" style={{ width: `${s.pct}%`, background: SEGMENT_COLOR[s.key] }} />
                ))}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#4B5A50]">
                {segments.map((s) => (
                    <li key={s.key} className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: SEGMENT_COLOR[s.key] }} />
                        {s.label} <strong className="tabular-nums text-[#13251A]">{fmt(s.amount)}</strong>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** El año en 12 columnas: cada mes entregado con su mezcla de pagado / ahorro / grupo. */
function YearStrip({ year, payouts }: { year: number; payouts: AdminFeePayout[] }) {
    const byMonth = useMemo(() => {
        const map = new Map<string, { total: number; paid: number; savings: number; fund: number }>();
        for (const p of payouts) {
            if (p.reversedAt) continue;
            const m = map.get(p.period) ?? { total: 0, paid: 0, savings: 0, fund: 0 };
            map.set(p.period, { total: m.total + p.total, paid: m.paid + p.paid, savings: m.savings + p.coveredSavings, fund: m.fund + p.coveredFund });
        }
        return map;
    }, [payouts]);
    const max = Math.max(0.01, ...[...byMonth.values()].map((m) => m.total));
    return (
        <div className="grid grid-cols-12 items-end gap-1 sm:gap-2" aria-label="Gestión entregada por mes">
            {cycleMonths(year).map((month, i) => {
                const m = byMonth.get(month.value);
                const height = m ? Math.max(12, (m.total / max) * 72) : 6;
                return (
                    <div key={month.value} className="flex flex-col items-center gap-1" title={m ? `${month.label}: ${fmt(m.total)}` : `${month.label}: sin entregar`}>
                        <div className="flex w-full flex-col-reverse overflow-hidden rounded-md bg-[#EEF1EE]" style={{ height }}>
                            {m && (['paid', 'savings', 'fund'] as const).map((key) => (
                                <span key={key} style={{ height: `${(m[key] / m.total) * 100}%`, background: SEGMENT_COLOR[key] }} />
                            ))}
                        </div>
                        <span className={`text-xs font-bold ${m ? 'text-[#13251A]' : 'text-[#9AA79E]'}`}>{MONTHS[i]}</span>
                    </div>
                );
            })}
        </div>
    );
}

function PayoutCard({ payout, onReverse, busy }: { payout: AdminFeePayout; onReverse: (id: string, reason: string) => Promise<void>; busy: boolean }) {
    const [open, setOpen] = useState(false);
    const [reversing, setReversing] = useState(false);
    const [reason, setReason] = useState('');
    const owing = payoutOutstanding(payout);
    const reversed = !!payout.reversedAt;
    return (
        <li className={`rounded-2xl border p-4 ${reversed ? 'border-dashed border-[#D5DED8] bg-[#FAFAF7] opacity-70' : 'border-[#E3E8E4] bg-white'}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                    <p className="font-display text-lg font-extrabold capitalize text-[#13251A]">{periodLabel(payout.period)}</p>
                    <p className="text-[13px] text-[#4B5A50]">
                        {reversed ? `Revertida: ${payout.reverseReason ?? ''}` : `Entregada el ${dayLabel(payout.paidOn)} a `}
                        {!reversed && <span className="capitalize">{payout.recipientName.toLowerCase()}</span>}
                    </p>
                </div>
                <p className={`font-display text-2xl font-extrabold tabular-nums ${reversed ? 'text-[#9AA79E] line-through' : 'text-[#0F6F82]'}`}>{fmt(payout.total)}</p>
            </div>
            <div className="mt-3"><SegmentBar payout={payout} /></div>
            {!reversed && owing.members > 0 && (
                <p className="mt-2 text-[13px] font-semibold text-[#7A5B12]">
                    {owing.members} {owing.members === 1 ? 'socio todavía la debe' : 'socios todavía la deben'}: {fmt(owing.amount)}. Cuando paguen, el dinero vuelve a su ahorro.
                </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
                    className="press flex min-h-11 items-center gap-1.5 rounded-xl bg-[#EEF4EF] px-3 text-sm font-bold text-[#1E4D2B]">
                    <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} /> {payout.items.length} socios
                </button>
                {!reversed && !reversing && (
                    <button type="button" onClick={() => setReversing(true)}
                        className="press flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-[#9B2C2C] hover:bg-rose-50">
                        <Undo2 size={16} /> Revertir
                    </button>
                )}
            </div>
            {reversing && (
                <form className="mt-3 flex flex-col gap-2 rounded-xl bg-rose-50/60 p-3" onSubmit={(e) => { e.preventDefault(); void onReverse(payout.id, reason).then(() => setReversing(false)); }}>
                    <label className="text-[13px] font-semibold text-[#13251A]">
                        Motivo (queda en el historial)
                        <input value={reason} onChange={(e) => setReason(e.target.value)} className={fieldClass} minLength={5} maxLength={500} required />
                    </label>
                    <p className="text-[13px] text-[#4B5A50]">Se anula el ingreso en la cuenta personal y el ahorro tomado vuelve a cada socio. Si el pago sigue encendido, el próximo corte vuelve a liquidar este mes con los datos de ese momento.</p>
                    <div className="flex gap-2">
                        <button type="submit" disabled={busy || reason.trim().length < 5} className="min-h-11 rounded-xl bg-[#9B2C2C] px-4 text-sm font-extrabold text-white disabled:opacity-50">Revertir</button>
                        <button type="button" onClick={() => setReversing(false)} className="min-h-11 rounded-xl px-4 text-sm font-bold text-[#4B5A50]">Cancelar</button>
                    </div>
                </form>
            )}
            {open && (
                <ul className="mt-3 divide-y divide-[#EEF1EE]">
                    {payout.items.map((item) => {
                        const state = itemState(item);
                        const fromSavings = item.fromFee + item.fromAgasajo;
                        return (
                            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                                <span className="min-w-0 flex-1 text-sm font-semibold capitalize text-[#13251A]">{item.fullName.toLowerCase()}</span>
                                <span className="text-right text-[13px] text-[#4B5A50]">
                                    {state === 'paid' && <span className="font-bold text-[#0F6F82]">Pagó {fmt(item.amount)}</span>}
                                    {state !== 'paid' && (
                                        <>
                                            {fromSavings > 0 && <>De su ahorro {fmt(fromSavings)}</>}
                                            {fromSavings > 0 && item.fromFund > 0 && ' · '}
                                            {item.fromFund > 0 && <>Del grupo {fmt(item.fromFund)}</>}
                                            {' · '}
                                            {state === 'owing'
                                                ? <span className="font-bold text-[#7A5B12]">debe {fmt(item.outstanding)}</span>
                                                : <span className="font-bold text-[#2E7D4F]">ya la pagó</span>}
                                        </>
                                    )}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </li>
    );
}

/**
 * «Gestión a la administración» (docs/pago-de-gestion.md): el día siguiente al vencimiento, la
 * gestión del mes sale del grupo y entra como ingreso en la cuenta personal elegida. Lo que un
 * socio no pagó se cubre con su ahorro (o con el grupo) y sigue pendiente.
 */
export default function AdminFeePayoutPanel({ groupId }: { groupId: string }) {
    const [data, setData] = useState<AdminFeePayoutOverview | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [recipient, setRecipient] = useState('');
    const [since, setSince] = useState('');
    const base = `/api/admin/charges/group/${encodeURIComponent(groupId)}/admin-fee-payouts`;

    const load = useCallback(async () => {
        try {
            const res = await fetch(base, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            const body = await res.json() as AdminFeePayoutOverview;
            setData(body);
            setRecipient(body.config.recipientUserId ?? body.recipients[0]?.userId ?? '');
            setSince(body.config.since ?? defaultSince(body.cycleYear, body.today));
            setFailed(false);
        } catch { setFailed(true); }
    }, [base]);
    useEffect(() => { void load(); }, [load]);

    async function call(path: string, method: string, body: unknown, done: string) {
        if (busy) return false;
        setBusy(true);
        try {
            const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            const out: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(out, 'No se pudo completar'));
            toast.success(done);
            await load();
            notifyChanged();
            return true;
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo completar');
            return false;
        } finally { setBusy(false); }
    }

    const saveConfig = async (enabled: boolean) => {
        // Encender (o mover el inicio) hacia meses que ya vencieron los entrega en el próximo corte:
        // se pide confirmación para que nunca pase sin querer.
        if (enabled && data && (!data.config.enabled || since !== data.config.since)) {
            const settled = data.payouts.filter((p) => !p.reversedAt).map((p) => p.period);
            const months = backfillMonths(since, data.today, data.cycleYear, settled);
            if (months.length && !(await somaConfirm({ title: '¿Entregar meses que ya vencieron?', message: backfillWarning(months) }))) return false;
        }
        return call(`${base}/config`, 'PUT', adminFeePayoutConfigBody({ enabled, recipientUserId: recipient, since }),
            enabled ? 'Pago de gestión encendido' : 'Pago de gestión apagado');
    };
    const runNow = async () => {
        if (!(await somaConfirm({ title: '¿Entregar la gestión ahora?', message: 'Se entregará ahora la gestión que ya venció y se avisará por WhatsApp a quienes se les cubrió con su ahorro.', confirmText: 'Sí, entregar' }))) return;
        await call(`${base}/run`, 'POST', {}, 'Gestión liquidada');
    };
    const reverse = async (id: string, reason: string) => { await call(`${base}/${encodeURIComponent(id)}/reverse`, 'POST', { reason }, 'Liquidación revertida'); };

    if (failed) return <SettingNote tone="lock">No se pudo consultar el pago de gestión. Recarga la página.</SettingNote>;
    if (!data) return <div className="skeleton h-40 rounded-3xl" aria-label="Cargando" />;

    const recipientName = data.recipients.find((r) => r.userId === data.config.recipientUserId)?.fullName;
    const cut = nextCutDay(data.nextCutAfter);
    const delivered = deliveredTotal(data.payouts);
    const dirty = (data.config.recipientUserId ?? '') !== recipient || (data.config.since ?? '') !== since;
    const status = data.config.enabled
        ? `Encendido · cada mes pasa a la cuenta personal de ${recipientName?.toLowerCase() ?? '—'}`
        : 'Apagado: la gestión se queda en la caja del grupo';

    return (
        <section aria-labelledby="admin-fee-title" className="flex w-full flex-col gap-3 text-[#13251A]">
            <SettingHero id="admin-fee-title" icon={<Briefcase size={24} />} title="Gestión a la administración" active={data.config.enabled}
                status={status}
                action={<GoldSwitch checked={data.config.enabled} disabled={busy || !recipient || !since} labelledBy="admin-fee-title"
                    onClick={() => void saveConfig(!data.config.enabled)} />} />

            <SettingPanel label={`Entregado en ${data.cycleYear}`}>
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <p className="font-display text-4xl font-extrabold tabular-nums text-[#0F6F82]">{fmt(delivered)}</p>
                    <p className="text-[13px] text-[#4B5A50]">
                        {data.config.enabled
                            ? !cut ? 'No hay más gestión por entregar en el ciclo'
                                : cut <= data.today ? <>Hay gestión vencida por entregar: sale en el próximo corte (cada 10 minutos desde las 8:00) o con «Liquidar ahora lo vencido»</>
                                    : <>Próximo corte: <strong className="text-[#13251A]">{dayLabel(cut)}</strong>, desde las 8:00</>
                            : 'Enciéndelo para entregar la gestión cada mes'}
                    </p>
                </div>
                <YearStrip year={data.cycleYear} payouts={data.payouts} />
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#4B5A50]">
                    <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: SEGMENT_COLOR.paid }} />Pagada por los socios</li>
                    <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: SEGMENT_COLOR.savings }} />Cubierta con su ahorro</li>
                    <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: SEGMENT_COLOR.fund }} />Puesta por el grupo</li>
                </ul>
            </SettingPanel>

            <SettingPanel label="Configuración">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="text-sm font-semibold">
                        Cuenta personal que recibe la gestión
                        <select value={recipient} onChange={(e) => setRecipient(e.target.value)} className={`${fieldClass} capitalize`}>
                            {!data.recipients.length && <option value="">No hay cuentas personales activas</option>}
                            {data.recipients.map((r) => <option key={r.userId} value={r.userId}>{r.fullName.toLowerCase()}</option>)}
                        </select>
                    </label>
                    <label className="text-sm font-semibold">
                        Desde qué mes
                        <select value={since} onChange={(e) => setSince(e.target.value)} className={fieldClass}>
                            {cycleMonths(data.cycleYear).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                        </select>
                    </label>
                </div>
                <div className="flex flex-wrap gap-2">
                    {dirty && <button type="button" disabled={busy || !recipient} onClick={() => void saveConfig(data.config.enabled)} className={primaryButtonClass}>Guardar</button>}
                    {data.config.enabled && (
                        <button type="button" disabled={busy} onClick={() => void runNow()}
                            className="press flex min-h-11 items-center gap-1.5 rounded-xl bg-[#EEF4EF] px-4 text-sm font-bold text-[#1E4D2B] disabled:opacity-50">
                            <Zap size={16} /> Liquidar ahora lo vencido
                        </button>
                    )}
                </div>
            </SettingPanel>

            <SettingPanel label="Cómo funciona">
                <EffectRow glyph="+1" title="El día siguiente al vencimiento"
                    text="La gestión de ese mes sale de la caja del grupo y entra como ingreso en la cuenta personal elegida. Se ve en el estado de cuenta de la caja y en Movimientos de la cuenta personal." />
                <EffectRow glyph="$" title="Si un socio no la pagó"
                    text="Se toma de su ahorro de cuota y, si no alcanza, de su agasajo. Si tampoco alcanza, lo pone el grupo. Su ahorro se ve reducido en su panel."
                    bg="#D3E8DA" fg="#174A2D" />
                <EffectRow glyph="↺" title="Sigue pendiente"
                    text="La gestión sigue por pagar (sin multa) y le siguen llegando los recordatorios. Cuando la paga, su ahorro vuelve a quedar completo. Los suspendidos también la pagan así."
                    bg="#F5ECD3" fg="#7A5B12" />
                <EffectRow glyph="✉" title="Aviso por WhatsApp"
                    text="A quien se le cubrió con su ahorro le llega un mensaje explicándolo, y a la administración el resumen del mes."
                    bg="#D6E1F2" fg="#1B3B6E" />
            </SettingPanel>

            {data.payouts.length > 0 && (
                <SettingPanel label="Entregas">
                    <ul className="flex flex-col gap-2">
                        {data.payouts.map((p) => <PayoutCard key={p.id} payout={p} onReverse={reverse} busy={busy} />)}
                    </ul>
                </SettingPanel>
            )}

            {!data.recipients.length && <SettingNote tone="lock">Primero habilita una cuenta personal (Gestión personal) para la persona que recibe la gestión.</SettingNote>}
        </section>
    );
}
