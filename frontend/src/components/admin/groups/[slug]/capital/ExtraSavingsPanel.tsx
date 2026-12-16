'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Settings2 } from 'lucide-react';
import { apiErrorMessage, extraSavingsDepositPayload, extraSavingsSettingsPayload, withdrawalActionPayload, type WithdrawalAction } from '@/lib/apiPayloads';
import { money, moneyShort, withdrawalSplit, type AdminWithdrawal, type GroupBooks } from '@/lib/capitalBooks';
import { CapitalDialog, DotTexture, fieldClass, heroClass, labelClass, panelClass, primaryButton, secondaryButton } from '@/components/capital/visuals';
import { somaConfirm } from '@/components/ui/SomaDialog';

export interface ExtraSavingsSettings {
    supported: boolean;
    enabled: boolean;
    depositsPaused: boolean;
    minDeposit: number;
    lastDepositMonth: number;
    cutDay: number;
    targetExtraPercent: number;
    targetAgasajoPercent: number;
}

export interface DepositRow { voucher_id: string; user_id: string; amount: number; date: string; name: string; transaction_id: string | null; bank_name: string | null }

const MONTHS = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const title = (name: string) => name.toLowerCase().replace(/(^|\s)\p{L}/gu, (l) => l.toUpperCase());
const cutLabel = (iso: string) => new Date(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', timeZone: 'America/Guayaquil' });

export default function ExtraSavingsPanel({ groupId, books, settings, withdrawals, deposits, onChanged }: {
    groupId: string;
    books: GroupBooks;
    settings: ExtraSavingsSettings;
    withdrawals: AdminWithdrawal[];
    deposits: DepositRow[];
    onChanged: () => Promise<void> | void;
}) {
    const [dialog, setDialog] = useState<null | { kind: 'deposit' } | { kind: 'settings' } | { kind: 'deliver' | 'reject' | 'approve'; w: AdminWithdrawal }>(null);
    const [busy, setBusy] = useState(false);
    const extra = books.totals.extra;
    const open = withdrawals.filter((w) => w.status === 'pending' || w.status === 'approved');
    const closed = withdrawals.filter((w) => !(w.status === 'pending' || w.status === 'approved'));

    const byMonth = useMemo(() => {
        const sums = Array(12).fill(0) as number[];
        for (const d of deposits) {
            const m = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', month: 'numeric' }).format(new Date(d.date))) - 1;
            sums[m] += Number(d.amount);
        }
        return sums;
    }, [deposits]);
    const maxMonth = Math.max(1, ...byMonth);

    async function post(url: string, body: unknown, ok: string) {
        setBusy(true);
        try {
            const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            const data = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(data, 'No se pudo completar la acción'));
            toast.success(ok);
            setDialog(null);
            await onChanged();
            return true;
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo completar la acción');
            return false;
        } finally {
            setBusy(false);
        }
    }
    const act = (w: AdminWithdrawal, action: WithdrawalAction, form: Record<string, unknown>, ok: string) =>
        post(`/api/admin/extra-savings/group/${groupId}/withdrawals/${w.id}/${action}`, withdrawalActionPayload(action, form), ok);
    const saveSettings = (patch: Partial<ExtraSavingsSettings>, ok: string) =>
        post(`/api/admin/extra-savings/group/${groupId}/settings`, extraSavingsSettingsPayload({ ...settings, ...patch }), ok);

    if (!settings.enabled) {
        return (
            <section className={`${heroClass} bg-[#1B3B6E] p-5 sm:p-6`}>
                <DotTexture color="#9CC0F2" opacity={0.16} />
                <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex-1">
                        <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#9CC0F2]">Ahorro extra</p>
                        <h2 className="mt-1 font-display text-2xl font-extrabold">Deja que los socios ahorren más</h2>
                        <p className="mt-1 text-sm text-[#DCE6F5]">Depositan cuando quieran (mínimo $20), ese dinero financia préstamos y actividades y gana interés. Lo retiran con una solicitud.</p>
                    </div>
                    <button type="button" disabled={busy} onClick={() => saveSettings({ enabled: true, depositsPaused: false }, 'Ahorro extra activado')} className="min-h-12 rounded-2xl bg-white px-5 text-[15px] font-extrabold text-[#1B3B6E] disabled:opacity-60">Activar ahorro extra</button>
                </div>
            </section>
        );
    }

    return (
        <div className="grid gap-5 lg:grid-cols-2 lg:gap-6 [&>*]:min-w-0">
            <section className={`${heroClass} bg-[#1B3B6E] p-5 sm:p-6`}>
                <DotTexture color="#9CC0F2" opacity={0.16} />
                <div className="relative flex items-start gap-3">
                    <div className="flex-1">
                        <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#9CC0F2]">Ahorro extra del grupo</p>
                        <p className="mt-1 font-display text-5xl font-extrabold leading-none tracking-tight">{moneyShort(Math.round((extra.free + extra.lent) * 100) / 100)}</p>
                        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[#DCE6F5]">
                            <span className="rounded-full bg-[#C9A24A] px-2.5 py-0.5 font-extrabold text-[#10301B]">+{money(extra.earned)}</span>
                            ganado · {money(extra.free)} libres
                        </p>
                    </div>
                    <button type="button" aria-label="Ajustes del ahorro extra" onClick={() => setDialog({ kind: 'settings' })} className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 hover:bg-white/20"><Settings2 className="h-5 w-5" /></button>
                </div>
                <div className="relative mt-5 grid h-28 grid-cols-12 items-end gap-1.5" role="img" aria-label={`Depósitos por mes: ${byMonth.map((v, i) => v > 0 ? `${MONTH_NAMES[i]} ${money(v)}` : '').filter(Boolean).join(', ') || 'ninguno todavía'}`}>
                    {byMonth.map((v, i) => (
                        <div key={i} className="flex h-full flex-col items-center justify-end gap-1">
                            {v > 0 && <span className="text-[11px] font-bold text-[#F4F7FC]">{moneyShort(Math.round(v))}</span>}
                            <span className="w-full rounded-md" style={{ height: v > 0 ? `${Math.max(6, (v / maxMonth) * 72)}px` : '4px', background: v > 0 ? '#9CC0F2' : i + 1 > settings.lastDepositMonth ? 'rgba(244,247,252,0.1)' : 'rgba(244,247,252,0.25)' }} />
                            <span className="text-[11px] text-[#DCE6F5]">{MONTHS[i]}</span>
                        </div>
                    ))}
                </div>
                <label className="relative mt-4 flex min-h-11 items-center gap-3 rounded-2xl bg-white/[0.08] px-3 text-sm">
                    <span className="flex-1">{settings.depositsPaused ? 'Depósitos pausados' : `Recibe depósitos hasta ${MONTH_NAMES[settings.lastDepositMonth - 1]} · mínimo ${money(settings.minDeposit)}`}</span>
                    <span className="text-xs font-bold">Pausar</span>
                    <input type="checkbox" checked={settings.depositsPaused} disabled={busy} onChange={(e) => saveSettings({ depositsPaused: e.target.checked }, e.target.checked ? 'Depósitos pausados' : 'Depósitos reanudados')} className="h-6 w-6 accent-[#9CC0F2]" />
                </label>
            </section>

            <section className="flex flex-col gap-3">
                <div className="flex items-center gap-2 px-1">
                    <h2 className="font-display text-xl font-extrabold">Retiros por resolver</h2>
                    {open.length > 0 && <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-[#C9A24A] px-1.5 text-xs font-extrabold text-[#10301B]">{open.length}</span>}
                </div>
                {open.length === 0 && <p className={`${panelClass} p-5 text-sm text-[#4B5A50]`}>Nadie ha pedido retirar su ahorro extra.</p>}
                {open.map((w) => {
                    const split = withdrawalSplit({ approvedAmount: w.approved_amount, requestedAmount: w.requested_amount, delivered: w.delivered }, w.freeNow);
                    return (
                        <article key={w.id} className={`${panelClass} flex flex-col gap-4 p-4 sm:p-5`}>
                            <div className="flex items-center gap-3">
                                <div className="min-w-0 flex-1">
                                    <p className="text-[15px] font-bold">{title(w.name)} {w.status === 'pending' ? 'quiere retirar' : 'retira'}</p>
                                    <p className="truncate text-xs text-[#4B5A50]">{w.reason || 'Sin motivo'} · {w.status === 'pending' ? 'por aprobar' : `aprobado · entregado ${money(w.delivered)}`}</p>
                                </div>
                                <span className="font-display text-2xl font-extrabold">{moneyShort(w.approved_amount ?? w.requested_amount)}</span>
                            </div>
                            <div>
                                <div className="flex h-10 overflow-hidden rounded-2xl" role="img" aria-label={`${money(split.now)} se pueden entregar el ${cutLabel(w.nextCutDate)}; ${money(split.waiting)} esperan a que vuelvan de los préstamos`}>
                                    {split.now > 0 && <span className="flex items-center bg-[#2F5FA8] pl-3 text-[13px] font-extrabold text-white" style={{ width: `${Math.max(split.nowPct, 18)}%` }}>{money(split.now)}</span>}
                                    {split.waiting > 0 && <span className="flex flex-1 items-center justify-end rounded-r-2xl border-2 border-l-0 border-dashed border-[#2F5FA8] pr-3 text-[13px] font-bold text-[#1B3B6E]" style={{ background: 'repeating-linear-gradient(45deg,#D6E1F2 0 6px,#fff 6px 10px)' }}>{split.now === 0 ? money(split.waiting) : ''}</span>}
                                </div>
                                <div className="mt-2 flex justify-between gap-3 text-xs">
                                    <span><b>{cutLabel(w.nextCutDate)}</b> <span className="text-[#4B5A50]">· lo que tiene libre</span></span>
                                    {split.waiting > 0 && <span className="text-right"><b>{money(split.waiting)}</b> <span className="text-[#4B5A50]">· al volver de préstamos</span></span>}
                                </div>
                            </div>
                            <div className="flex gap-2">
                                {w.status === 'pending' ? (
                                    <>
                                        <button type="button" onClick={() => setDialog({ kind: 'reject', w })} className="min-h-12 flex-1 rounded-2xl bg-[#FCE8EC] text-sm font-bold text-[#9F1239]">Rechazar</button>
                                        <button type="button" onClick={() => setDialog({ kind: 'approve', w })} className={`${primaryButton} flex-[2]`}>Aprobar retiro</button>
                                    </>
                                ) : (
                                    <>
                                        <button type="button" disabled={busy} onClick={async () => { if (await somaConfirm({ title: '¿Cerrar este retiro?', message: 'Lo ya entregado queda entregado y su ahorro extra vuelve a financiar préstamos.', confirmText: 'Sí, cerrarlo' })) await act(w, 'cancel', {}, 'Retiro cerrado'); }} className={secondaryButton}>Cerrar</button>
                                        <button type="button" disabled={split.now <= 0} onClick={() => setDialog({ kind: 'deliver', w })} className={`${primaryButton} flex-[2]`}>{split.now > 0 ? `Entregar ${money(split.now)}` : 'Esperando que vuelva'}</button>
                                    </>
                                )}
                            </div>
                        </article>
                    );
                })}
            </section>

            <section className="flex flex-col gap-3 lg:col-span-2">
                <div className="flex items-center justify-between gap-3 px-1">
                    <h2 className="font-display text-xl font-extrabold">Depósitos</h2>
                    <button type="button" onClick={() => setDialog({ kind: 'deposit' })} disabled={settings.depositsPaused} className="flex min-h-11 items-center gap-2 rounded-2xl bg-[#2F5FA8] px-4 text-sm font-extrabold text-white disabled:opacity-50"><Plus className="h-4 w-4" />Registrar depósito</button>
                </div>
                <div className={`${panelClass} px-4 py-1`}>
                    {deposits.length === 0 && <p className="py-5 text-center text-sm text-[#4B5A50]">Sin depósitos todavía.</p>}
                    {deposits.slice(0, 12).map((d) => (
                        <div key={d.voucher_id} className="flex items-center gap-3 border-b border-[#F1F0EA] py-3 last:border-0">
                            <span className="min-w-0 flex-1 truncate text-sm"><b className="capitalize">{d.name.toLowerCase()}</b> <span className="text-[#4B5A50]">· {new Date(d.date).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' })}{d.bank_name ? ` · ${d.bank_name}` : ''}</span></span>
                            <span className="font-display font-extrabold">+{money(d.amount)}</span>
                        </div>
                    ))}
                </div>
                {closed.length > 0 && (
                    <details className="px-1 text-sm text-[#4B5A50]">
                        <summary className="min-h-11 cursor-pointer py-2 font-bold text-[#13251A]">Retiros anteriores ({closed.length})</summary>
                        <ul className="mt-1 flex flex-col gap-1">
                            {closed.map((w) => <li key={w.id}>{title(w.name)} · {money(w.requested_amount)} · {({ delivered: 'entregado', rejected: 'rechazado', cancelled: 'cerrado' } as Record<string, string>)[w.status] ?? w.status}{w.delivered > 0 ? ` (${money(w.delivered)} entregados)` : ''}</li>)}
                        </ul>
                    </details>
                )}
            </section>

            {dialog?.kind === 'deposit' && <DepositDialog members={books.members} minDeposit={settings.minDeposit} busy={busy} onClose={() => setDialog(null)}
                onSubmit={(form) => post(`/api/admin/extra-savings/group/${groupId}/deposits`, extraSavingsDepositPayload(form), 'Depósito registrado')} />}
            {dialog?.kind === 'settings' && <SettingsDialog settings={settings} busy={busy} onClose={() => setDialog(null)} onSubmit={(patch) => saveSettings(patch, 'Ajustes guardados')} />}
            {dialog && (dialog.kind === 'approve' || dialog.kind === 'reject' || dialog.kind === 'deliver') && (
                <WithdrawalDialog kind={dialog.kind} w={dialog.w} busy={busy} onClose={() => setDialog(null)}
                    onSubmit={(form) => act(dialog.w, dialog.kind, form, { approve: 'Retiro aprobado', reject: 'Retiro rechazado', deliver: 'Entrega registrada' }[dialog.kind])} />
            )}
        </div>
    );
}

function DepositDialog({ members, minDeposit, busy, onClose, onSubmit }: {
    members: GroupBooks['members']; minDeposit: number; busy: boolean; onClose: () => void;
    onSubmit: (form: Record<string, unknown>) => Promise<boolean>;
}) {
    const today = new Date().toISOString().slice(0, 10);
    const [form, setForm] = useState({ userId: '', amount: '', paidAt: today, transactionId: '', bankName: '' });
    const valid = form.userId && Number(form.amount) >= minDeposit;
    return (
        <CapitalDialog title="Registrar depósito" subtitle={`Ahorro extra · mínimo ${money(minDeposit)}`} onClose={onClose} busy={busy}
            footer={<><button type="button" className={secondaryButton} onClick={onClose} disabled={busy}>Cancelar</button>
                <button type="button" className={primaryButton} disabled={busy || !valid} onClick={() => onSubmit({ ...form, paidAt: form.paidAt ? new Date(`${form.paidAt}T12:00:00-05:00`).toISOString() : '' })}>{busy ? 'Guardando…' : 'Registrar'}</button></>}>
            <div className="flex flex-col gap-4">
                <label className={labelClass}>Socio
                    <select className={fieldClass} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
                        <option value="">Elige al socio</option>
                        {members.map((m) => <option key={m.userId} value={m.userId}>{title(m.name)}</option>)}
                    </select>
                </label>
                <label className={labelClass}>Monto
                    <input inputMode="decimal" className={`${fieldClass} font-display text-2xl font-extrabold`} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={minDeposit.toFixed(2)} />
                </label>
                <label className={labelClass}>Fecha del depósito
                    <input type="date" className={fieldClass} value={form.paidAt} onChange={(e) => setForm({ ...form, paidAt: e.target.value })} />
                </label>
                <div className="grid grid-cols-2 gap-3">
                    <label className={labelClass}>N.º de comprobante
                        <input className={fieldClass} value={form.transactionId} onChange={(e) => setForm({ ...form, transactionId: e.target.value })} placeholder="Opcional" />
                    </label>
                    <label className={labelClass}>Banco
                        <input className={fieldClass} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} placeholder="Opcional" />
                    </label>
                </div>
                <p className="text-sm text-[#4B5A50]">Con el número de comprobante, SOMA impide registrar el mismo depósito dos veces.</p>
            </div>
        </CapitalDialog>
    );
}

function WithdrawalDialog({ kind, w, busy, onClose, onSubmit }: {
    kind: 'approve' | 'reject' | 'deliver'; w: AdminWithdrawal; busy: boolean; onClose: () => void;
    onSubmit: (form: Record<string, unknown>) => Promise<boolean>;
}) {
    const split = withdrawalSplit({ approvedAmount: w.approved_amount, requestedAmount: w.requested_amount, delivered: w.delivered }, w.freeNow);
    const [amount, setAmount] = useState(kind === 'deliver' ? split.now.toFixed(2) : w.requested_amount.toFixed(2));
    const [text, setText] = useState('');
    const [method, setMethod] = useState<'cash' | 'transfer' | 'other'>('cash');
    const [key] = useState(() => crypto.randomUUID());
    const titles = { approve: 'Aprobar retiro', reject: 'Rechazar retiro', deliver: 'Registrar entrega' };
    const canSubmit = kind === 'reject' ? text.trim().length > 0 : Number(amount) > 0;
    const submit = () => onSubmit(kind === 'approve'
        ? { amount: Number(amount) !== w.requested_amount ? amount : '', note: text }
        : kind === 'reject' ? { reason: text } : { amount, method, reference: text, idempotencyKey: key });
    return (
        <CapitalDialog title={titles[kind]} subtitle={`${title(w.name)} pidió ${money(w.requested_amount)}`} onClose={onClose} busy={busy}
            footer={<><button type="button" className={secondaryButton} onClick={onClose} disabled={busy}>Cancelar</button>
                <button type="button" className={kind === 'reject' ? 'min-h-12 flex-1 rounded-2xl bg-[#9F1239] px-5 font-extrabold text-white disabled:opacity-50' : primaryButton} disabled={busy || !canSubmit} onClick={submit}>{busy ? 'Guardando…' : titles[kind]}</button></>}>
            <div className="flex flex-col gap-4">
                {kind !== 'reject' && (
                    <label className={labelClass}>{kind === 'deliver' ? `Monto que entregas (hasta ${money(split.now)})` : 'Monto aprobado'}
                        <input inputMode="decimal" className={`${fieldClass} font-display text-2xl font-extrabold`} value={amount} onChange={(e) => setAmount(e.target.value)} />
                    </label>
                )}
                {kind === 'deliver' && (
                    <fieldset className="flex flex-col gap-2">
                        <legend className="text-sm font-bold">Cómo se entrega</legend>
                        <div className="grid grid-cols-3 gap-2">
                            {([['cash', 'Efectivo'], ['transfer', 'Transferencia'], ['other', 'Otro']] as const).map(([v, label]) => (
                                <button key={v} type="button" aria-pressed={method === v} onClick={() => setMethod(v)} className={`min-h-12 rounded-2xl text-sm font-bold ${method === v ? 'bg-[#1E4D2B] text-white' : 'bg-white text-[#13251A]'}`}>{label}</button>
                            ))}
                        </div>
                    </fieldset>
                )}
                {kind === 'approve' && split.waiting > 0 && <p className="rounded-2xl bg-[#E9EFF8] p-3 text-sm text-[#1B3B6E]">Hoy tiene libre {money(split.now)}: eso se entrega el {cutLabel(w.nextCutDate)}. Los otros {money(split.waiting)} se entregan cuando vuelvan de los préstamos.</p>}
                <label className={labelClass}>{kind === 'reject' ? 'Motivo (se le envía por WhatsApp)' : kind === 'deliver' ? 'Referencia (opcional)' : 'Nota para el socio (opcional)'}
                    <textarea className={`${fieldClass} min-h-24 py-3`} value={text} onChange={(e) => setText(e.target.value)} />
                </label>
            </div>
        </CapitalDialog>
    );
}

function SettingsDialog({ settings, busy, onClose, onSubmit }: {
    settings: ExtraSavingsSettings; busy: boolean; onClose: () => void;
    onSubmit: (patch: Partial<ExtraSavingsSettings>) => Promise<boolean>;
}) {
    const [form, setForm] = useState({
        minDeposit: String(settings.minDeposit), lastDepositMonth: String(settings.lastDepositMonth),
        targetExtraPercent: String(settings.targetExtraPercent), targetAgasajoPercent: String(settings.targetAgasajoPercent), enabled: settings.enabled,
    });
    return (
        <CapitalDialog title="Ajustes del ahorro extra" subtitle="Cambian los préstamos que se den desde ahora; los ya entregados no cambian." onClose={onClose} busy={busy}
            footer={<><button type="button" className={secondaryButton} onClick={onClose} disabled={busy}>Cancelar</button>
                <button type="button" className={primaryButton} disabled={busy} onClick={() => onSubmit({
                    enabled: form.enabled, minDeposit: Number(form.minDeposit), lastDepositMonth: Number(form.lastDepositMonth),
                    targetExtraPercent: Number(form.targetExtraPercent), targetAgasajoPercent: Number(form.targetAgasajoPercent),
                })}>{busy ? 'Guardando…' : 'Guardar'}</button></>}>
            <div className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                    <label className={labelClass}>Depósito mínimo
                        <input inputMode="decimal" className={fieldClass} value={form.minDeposit} onChange={(e) => setForm({ ...form, minDeposit: e.target.value })} />
                    </label>
                    <label className={labelClass}>Último mes
                        <select className={fieldClass} value={form.lastDepositMonth} onChange={(e) => setForm({ ...form, lastDepositMonth: e.target.value })}>
                            {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                        </select>
                    </label>
                </div>
                <div className="rounded-[22px] bg-white p-4">
                    <p className="text-sm font-extrabold">Cómo se financia cada préstamo</p>
                    <p className="mt-1 text-xs text-[#4B5A50]">Son metas: si una bolsa no alcanza, las otras completan.</p>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                        <label className={labelClass}>% del ahorro extra
                            <input inputMode="decimal" className={fieldClass} value={form.targetExtraPercent} onChange={(e) => setForm({ ...form, targetExtraPercent: e.target.value })} />
                        </label>
                        <label className={labelClass}>% del grupo en agasajo
                            <input inputMode="decimal" className={fieldClass} value={form.targetAgasajoPercent} onChange={(e) => setForm({ ...form, targetAgasajoPercent: e.target.value })} />
                        </label>
                    </div>
                </div>
                <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-white px-4 text-sm font-bold">
                    <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} className="h-6 w-6 accent-[#1E4D2B]" />
                    Ahorro extra activado
                </label>
            </div>
        </CapitalDialog>
    );
}
