'use client';

import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { BUCKET_STYLE, memberStory, money, sumBuckets, withdrawalSplit, type CapitalBucket, type MemberCapital, type StoryEntry } from '@/lib/capitalBooks';
import { BucketRing, CapitalDialog, DotTexture, Jar, fieldClass, heroClass, labelClass, panelClass, primaryButton, secondaryButton } from '@/components/capital/visuals';
import { somaConfirm } from '@/components/ui/SomaDialog';

const TONE: Record<StoryEntry['tone'], { dot: string; ring: string; glyph: string; amount: string }> = {
    in: { dot: '#2E7D4F', ring: '#2E7D4F', glyph: '+', amount: '#13251A' },
    out: { dot: '#13251A', ring: '#13251A', glyph: '→', amount: '#4B5A50' },
    gain: { dot: '#C9A24A', ring: '#C9A24A', glyph: '$', amount: '#7A5B12' },
    pending: { dot: '#FFFFFF', ring: '#B9C2BB', glyph: '…', amount: '#4B5A50' },
};
const cut = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', timeZone: 'America/Guayaquil' }) : '');

/**
 * "Mi capital trabajando" (grupos 2027+, docs/ahorro-extra.md): la vasija con lo que está en
 * caja, las tres bolsas, la historia de su dinero (sin nombres de deudores) y su retiro.
 */
export default function MemberCapitalCard({ data, readOnly = false, onRequestWithdrawal, onCancelWithdrawal }: {
    data: MemberCapital;
    /** Cuenta adicional que mira su dueño: sin pedir ni cancelar retiros (docs/cuenta-adicional.md). */
    readOnly?: boolean;
    onRequestWithdrawal: (form: { amount: number; reason: string }) => Promise<void>;
    onCancelWithdrawal: (id: string) => Promise<void>;
}) {
    const [asking, setAsking] = useState(false);
    const [form, setForm] = useState({ amount: '', reason: '' });
    const [busy, setBusy] = useState(false);
    const books = data.books && data.books.enabled ? data.books : null;
    const story = useMemo(() => (books ? memberStory(books.ventures, data.deposits ?? [], data.withdrawals ?? []) : []), [books, data.deposits, data.withdrawals]);
    if (!books) return null;

    const total = sumBuckets(books.buckets, 'free') + sumBuckets(books.buckets, 'lent');
    const free = sumBuckets(books.buckets, 'free');
    const lent = sumBuckets(books.buckets, 'lent');
    const earned = sumBuckets(books.buckets, 'earned');
    const extra = books.buckets.extra;
    const open = (data.withdrawals ?? []).find((w) => w.status === 'pending' || w.status === 'approved') ?? null;
    const split = open ? withdrawalSplit({ approvedAmount: open.approvedAmount, requestedAmount: open.requestedAmount, delivered: open.delivered }, extra.free) : null;
    const [whole, cents] = money(total).split('.');

    async function submit() {
        setBusy(true);
        try {
            await onRequestWithdrawal({ amount: Number(form.amount), reason: form.reason });
            toast.success('Pedido enviado. La administración te avisará por WhatsApp.');
            setAsking(false);
            setForm({ amount: '', reason: '' });
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo enviar el pedido');
        } finally {
            setBusy(false);
        }
    }

    const steps = open ? [
        { label: 'Pedido', sub: new Date(open.createdAt).toLocaleDateString('es-EC', { day: 'numeric', month: 'short' }), done: true },
        { label: 'Aprobado', sub: open.status === 'approved' ? 'listo' : 'en revisión', done: open.status === 'approved' },
        open.delivered > 0
            ? { label: 'Entregado', sub: money(open.delivered), done: true }
            : { label: cut(open.nextCutDate), sub: split && split.now > 0 ? money(split.now) : '—', done: false },
        { label: 'En espera', sub: split && split.waiting > 0 ? money(split.waiting) : '—', done: false },
    ] : [];

    return (
        <section aria-labelledby="mi-capital" className="space-y-5 text-[#13251A]">
            <div className={`${heroClass} bg-[#1E4D2B] p-5 sm:p-7`}>
                <DotTexture />
                <div className="relative flex items-end gap-3">
                    <div className="min-w-0 flex-1 pb-2">
                        <p id="mi-capital" className="text-xs font-bold uppercase tracking-[0.08em] text-[#C9A24A]">Mi capital trabajando</p>
                        <p className="mt-1 font-display text-5xl font-extrabold leading-none tracking-tight sm:text-6xl">{whole}<span className="text-2xl opacity-75 sm:text-3xl">.{cents}</span></p>
                        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                            <span className="rounded-full bg-[#C9A24A] px-2.5 py-1 font-extrabold text-[#10301B]">+{money(earned)}</span>
                            <span className="text-[#D9E5DC]">ganado este año</span>
                        </p>
                    </div>
                    <Jar buckets={books.buckets} width={136} />
                </div>
                <div className="relative mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-[18px] border border-white/15 bg-white/[0.08] p-3">
                        <p className="text-xs text-[#D9E5DC]">En la vasija</p>
                        <p className="mt-0.5 font-display text-xl font-bold">{money(free)}</p>
                    </div>
                    <div className="rounded-[18px] border border-[#C9A24A]/45 bg-[#C9A24A]/15 p-3">
                        <p className="text-xs text-[#EBD9A8]">Afuera, trabajando</p>
                        <p className="mt-0.5 font-display text-xl font-bold">{money(lent)}</p>
                    </div>
                </div>
            </div>

            <div>
                <h2 className="mb-3 px-1 font-display text-xl font-extrabold">Tus tres bolsas</h2>
                <div className="grid grid-cols-3 gap-2 sm:gap-4">
                    {(['extra', 'fee', 'agasajo'] as CapitalBucket[]).map((bucket) => {
                        const m = books.buckets[bucket];
                        return (
                            <article key={bucket} className={`${panelClass} flex flex-col items-center gap-1.5 px-2 py-4`}>
                                <BucketRing bucket={bucket} money={m} />
                                <p className="text-xs font-bold uppercase tracking-wide text-[#4B5A50]">{BUCKET_STYLE[bucket].short}</p>
                                <p className="font-display text-lg font-extrabold sm:text-xl">{money(m.free + m.lent)}</p>
                                <p className="text-xs font-bold text-[#7A5B12]">+{money(m.earned)}</p>
                            </article>
                        );
                    })}
                </div>
                <p className="mt-3 px-1 text-xs leading-relaxed text-[#4B5A50]">En cada anillo: color = en la vasija, dorado = lo que ganó, gris = prestado. El interés de cuota y agasajo se reparte en diciembre con las normas del grupo; tu ahorro extra te lo llevas completo.</p>
            </div>

            {story.length > 0 && (
                <div className={`${panelClass} p-5`}>
                    <h2 className="mb-4 font-display text-xl font-extrabold">Así trabajó tu dinero</h2>
                    <ol className="flex flex-col">
                        {story.map((s, i) => {
                            const tone = TONE[s.tone];
                            return (
                                <li key={s.key} className="relative grid grid-cols-[34px_minmax(0,1fr)_auto] gap-3 pb-4">
                                    {i < story.length - 1 && <span aria-hidden="true" className="absolute left-[14px] top-8 h-[calc(100%-24px)] w-0.5 bg-[#E4E1D6]" />}
                                    <span aria-hidden="true" className="relative z-10 flex h-[30px] w-[30px] items-center justify-center rounded-full border-2 text-sm font-extrabold text-white" style={{ background: tone.dot, borderColor: tone.ring, color: s.tone === 'pending' ? '#4B5A50' : '#fff' }}>{tone.glyph}</span>
                                    <span className="flex flex-col gap-0.5 pt-1">
                                        <span className="text-xs font-semibold text-[#4B5A50]">{s.when}</span>
                                        <span className="text-sm font-semibold leading-snug">{s.what}</span>
                                    </span>
                                    <span className="whitespace-nowrap pt-1 font-display text-base font-extrabold" style={{ color: tone.amount }}>{s.amount}</span>
                                </li>
                            );
                        })}
                    </ol>
                    <p className="pl-11 text-xs text-[#4B5A50]">Por privacidad no se muestra a quién se prestó.</p>
                </div>
            )}

            {data.enabled && (
                <div className="rounded-[26px] bg-[#E9EFF8] p-5">
                    {open && split ? (
                        <>
                            <div className="flex items-baseline justify-between gap-3">
                                <h2 className="font-display text-lg font-extrabold text-[#1B3B6E]">Tu retiro de {money(open.approvedAmount ?? open.requestedAmount)}</h2>
                                {!readOnly && <button type="button" disabled={busy} onClick={async () => { if (!(await somaConfirm({ title: '¿Cancelar tu retiro?', confirmText: 'Sí, cancelarlo', cancelText: 'No, seguir', danger: true }))) return; try { await onCancelWithdrawal(open.id); toast.success('Retiro cancelado'); } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cancelar'); } }} className="min-h-11 text-sm font-semibold text-[#1B3B6E]">Cancelar</button>}
                            </div>
                            <ol className="relative mt-4 grid grid-cols-4">
                                <span aria-hidden="true" className="absolute left-[12%] right-[12%] top-[13px] h-1 rounded-full bg-[#C5D3EA]" />
                                {steps.map((st) => (
                                    <li key={st.label} className="relative flex flex-col items-center gap-1.5 text-center">
                                        <span className={`flex h-[30px] w-[30px] items-center justify-center rounded-full border-[3px] border-[#E9EFF8] text-xs font-extrabold text-white ${st.done ? 'bg-[#2F5FA8]' : 'bg-[#8EA3C6]'}`}>{st.done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : ''}</span>
                                        <span className="text-xs font-bold leading-tight text-[#1B3B6E]">{st.label}</span>
                                        <span className="text-xs text-[#3B527A]">{st.sub}</span>
                                    </li>
                                ))}
                            </ol>
                            {split.waiting > 0 && <p className="mt-3 text-xs text-[#1B3B6E]">Lo que está prestado te llega cuando vuelva de los préstamos; mientras tanto tu ahorro extra no se presta de nuevo.</p>}
                        </>
                    ) : (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                            <div className="flex-1">
                                <h2 className="font-display text-lg font-extrabold text-[#1B3B6E]">Tu ahorro extra: {money(extra.free + extra.lent)}</h2>
                                <p className="text-sm text-[#1B3B6E]">{data.config?.depositsOpen ? `Para depositar, envía el comprobante por WhatsApp y escribe «ahorro extra». Mínimo ${money(data.config.minDeposit)}.` : 'Este mes el grupo no recibe depósitos de ahorro extra.'}</p>
                            </div>
                            {!readOnly && data.canRequestWithdrawal && extra.free + extra.lent > 0 && (
                                <button type="button" onClick={() => setAsking(true)} className="min-h-12 rounded-2xl bg-[#1B3B6E] px-5 text-[15px] font-bold text-white">Retirar ahorro extra</button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {asking && (
                <CapitalDialog title="Retirar ahorro extra" subtitle={`Tienes ${money(extra.free)} en caja y ${money(extra.lent)} prestados. Se entrega el ${cut(data.config?.nextCutDate)}.`} onClose={() => setAsking(false)} busy={busy}
                    footer={<><button type="button" className={secondaryButton} disabled={busy} onClick={() => setAsking(false)}>Cancelar</button>
                        <button type="button" className={primaryButton} disabled={busy || !(Number(form.amount) > 0) || Number(form.amount) > extra.free + extra.lent} onClick={submit}>{busy ? 'Enviando…' : 'Pedir retiro'}</button></>}>
                    <div className="flex flex-col gap-4">
                        <label className={labelClass}>¿Cuánto quieres retirar?
                            <input inputMode="decimal" className={`${fieldClass} font-display text-2xl font-extrabold`} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={(extra.free + extra.lent).toFixed(2)} />
                        </label>
                        {Number(form.amount) > extra.free && Number(form.amount) <= extra.free + extra.lent && (
                            <p className="rounded-2xl bg-[#E9EFF8] p-3 text-sm text-[#1B3B6E]">Recibes {money(extra.free)} en el corte; los otros {money(Number(form.amount) - extra.free)} cuando vuelvan de los préstamos.</p>
                        )}
                        <label className={labelClass}>Motivo (opcional)
                            <input className={fieldClass} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
                        </label>
                    </div>
                </CapitalDialog>
            )}
        </section>
    );
}
