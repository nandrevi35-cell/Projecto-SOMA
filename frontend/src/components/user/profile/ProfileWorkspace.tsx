"use client";

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Cake, ChevronRight, IdCard, KeyRound, LogOut, Mail, Pencil, Phone, ShieldCheck, UserRound, UserX, VenusAndMars } from 'lucide-react';
import { Card, Eyebrow, Hero, PanelError, PanelLoading, Sheet } from '@/components/user/panel/ui';
import { logout } from '@/lib/logout';
import { storedUserFrom } from '@/lib/loginResponse';
import { passwordChecks, passwordReady } from '@/lib/accountActivation';
import { DELETION_EXPLAINER, DELETION_REASON_MAX, deletionStatusView } from '@/lib/accountDeletion';
import { somaConfirm } from '@/components/ui/SomaDialog';
import {
    AVATARS, FIELD_ACTION, FIELD_LABEL, STATUS_TEXT, avatarSrc, birthDateText, initialsOf, namesText, nicknameProblem,
    pendingRequest, phoneText, requestValueText, sexoText, type MemberProfile, type ProfileField, type ProfileRequest,
} from '@/lib/profile';
import { MemberAvatar, rememberProfile, STORED_USER_EVENT } from './MemberAvatar';

const SINCE = new Intl.DateTimeFormat('es-EC', { month: 'long', year: 'numeric', timeZone: 'America/Guayaquil' });

async function errorText(response: Response, fallback: string): Promise<string> {
    try {
        const body = await response.json();
        const message = Array.isArray(body?.message) ? body.message[0] : body?.message;
        return typeof message === 'string' && message ? message : fallback;
    } catch { return fallback; }
}

async function send(path: string, method: string, body?: unknown): Promise<MemberProfile> {
    const response = await fetch(`/api/user/profile${path}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
    });
    if (!response.ok) throw new Error(await errorText(response, 'No se pudo guardar. Inténtalo de nuevo.'));
    return response.json();
}

type Dialog = { kind: 'avatar' } | { kind: 'email' } | { kind: 'phone' } | { kind: 'password' } | { kind: 'delete' } | { kind: 'request'; field: ProfileField } | null;

/**
 * Perfil del socio (docs/perfil.md): su avatar, su apodo y todos sus datos. Apodo, avatar y
 * correo los cambia él; el WhatsApp con un código al número nuevo; fecha de nacimiento y sexo
 * con aprobación; nombres y cédula con «Pedir corrección».
 */
export function ProfileWorkspace() {
    const [profile, setProfile] = useState<MemberProfile | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [dialog, setDialog] = useState<Dialog>(null);

    const load = useCallback(async () => {
        try {
            const response = await fetch('/api/user/profile', { cache: 'no-store' });
            if (!response.ok) throw new Error(await errorText(response, 'No pudimos abrir tu perfil.'));
            setProfile(await response.json());
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No pudimos abrir tu perfil.');
        }
    }, []);
    useEffect(() => { void load(); }, [load]);

    const apply = useCallback((next: MemberProfile) => {
        setProfile(next);
        rememberProfile({ nickname: next.nickname, avatar: next.avatar });
    }, []);

    if (error) return <PanelError message={error} />;
    if (!profile) return <PanelLoading label="Cargando tu perfil…" />;

    const close = () => setDialog(null);
    const initials = initialsOf(profile.names);
    const history = profile.requests.filter((r) => r.status !== 'pending');

    return (
        <div className="screen-enter mx-auto max-w-3xl space-y-3 p-4 md:space-y-4 md:p-8">
            <Hero>
                <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
                    <button type="button" onClick={() => setDialog({ kind: 'avatar' })} className="press relative rounded-full ring-4 ring-[#C9A24A]/40" aria-label="Cambiar avatar">
                        <MemberAvatar avatar={profile.avatar} initials={initials} size={96} />
                        <span className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#C9A24A] text-[#13251A] shadow-lg"><Pencil className="h-4 w-4" aria-hidden="true" /></span>
                    </button>
                    <div className="min-w-0">
                        <p className="text-[13px] text-[#CFE0D2]">Tu perfil</p>
                        <h1 className="font-display text-[30px] font-extrabold leading-tight tracking-tight md:text-4xl">Hola, {profile.greetingName}</h1>
                        <p className="mt-1 text-sm text-[#CFE0D2]">{profile.fullName || namesText(profile.names)}</p>
                        {profile.memberSince && <p className="mt-0.5 text-sm text-[#CFE0D2] first-letter:uppercase">En SOMA desde {SINCE.format(new Date(profile.memberSince))}</p>}
                    </div>
                </div>
            </Hero>

            <NicknameCard profile={profile} onSaved={apply} />

            <Card>
                <Eyebrow>Tus datos</Eyebrow>
                <p className="mt-1 text-sm text-[#4B5A50]">Los datos que SOMA tiene de ti. Algunos los cambias tú; otros los revisa la administración.</p>
                <ul className="mt-3 divide-y divide-[#EFEDE6]">
                    <RequestRow profile={profile} field="nombres" icon={<UserRound className="h-5 w-5" />} value={namesText(profile.names)} onAsk={() => setDialog({ kind: 'request', field: 'nombres' })} onChanged={apply} />
                    <RequestRow profile={profile} field="cedula" icon={<IdCard className="h-5 w-5" />} value={profile.cedula} onAsk={() => setDialog({ kind: 'request', field: 'cedula' })} onChanged={apply} />
                    <RequestRow profile={profile} field="fecha_nacimiento" icon={<Cake className="h-5 w-5" />} value={birthDateText(profile.fechaNacimiento)} onAsk={() => setDialog({ kind: 'request', field: 'fecha_nacimiento' })} onChanged={apply} />
                    <RequestRow profile={profile} field="sexo" icon={<VenusAndMars className="h-5 w-5" />} value={sexoText(profile.sexo)} onAsk={() => setDialog({ kind: 'request', field: 'sexo' })} onChanged={apply} />
                    <DataRow icon={<Mail className="h-5 w-5" />} label="Correo" value={profile.email || 'Sin registrar'} action="Cambiar" onAction={() => setDialog({ kind: 'email' })} />
                    <DataRow
                        icon={<Phone className="h-5 w-5" />}
                        label="WhatsApp"
                        value={phoneText(profile.telefono)}
                        badge={profile.whatsappVerified ? 'Verificado' : undefined}
                        hint={profile.pendingPhone ? `Esperando el código enviado al ${phoneText(profile.pendingPhone.phone)}` : 'Aquí te llegan tus avisos de SOMA.'}
                        action={profile.pendingPhone ? 'Escribir código' : 'Cambiar'}
                        onAction={() => setDialog({ kind: 'phone' })}
                    />
                </ul>
            </Card>

            {history.length > 0 && (
                <Card>
                    <Eyebrow>Tus solicitudes recientes</Eyebrow>
                    <ul className="mt-2 space-y-2">
                        {history.map((request) => <HistoryItem key={request.id} request={request} />)}
                    </ul>
                </Card>
            )}

            <Card>
                <Eyebrow>Seguridad</Eyebrow>
                <ul className="mt-2 divide-y divide-[#EFEDE6]">
                    <DataRow icon={<KeyRound className="h-5 w-5" />} label="Contraseña" value="••••••••" hint="Con ella entras a SOMA en la web." action="Cambiar" onAction={() => setDialog({ kind: 'password' })} />
                    <DataRow icon={<ShieldCheck className="h-5 w-5" />} label="En la app de Android" value="Huella o PIN" hint="Se elige en la app al vincular tu cuenta." />
                </ul>
                <button type="button" onClick={() => { void logout(); }} className="press mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-[#F1D5CF] px-4 text-sm font-bold text-[#C2412D] hover:bg-[#FDF3F1]">
                    <LogOut className="h-4 w-4" aria-hidden="true" /> Cerrar sesión
                </button>
            </Card>

            <DeleteAccountCard profile={profile} onAsk={() => setDialog({ kind: 'delete' })} onChanged={apply} />
            <p className="pb-2 text-center text-sm text-[#4B5A50]">
                <a href="/privacidad" className="font-bold text-[#1E4D2B] underline">Política de privacidad</a>
            </p>

            {dialog?.kind === 'delete' && <DeleteAccountSheet onClose={close} onSaved={apply} />}
            {dialog?.kind === 'avatar' && <AvatarSheet profile={profile} initials={initials} onClose={close} onSaved={apply} />}
            {dialog?.kind === 'email' && <EmailSheet profile={profile} onClose={close} onSaved={apply} />}
            {dialog?.kind === 'phone' && <PhoneSheet profile={profile} onClose={close} onSaved={apply} />}
            {dialog?.kind === 'password' && <PasswordSheet profile={profile} onClose={close} />}
            {dialog?.kind === 'request' && <RequestSheet profile={profile} field={dialog.field} onClose={close} onSaved={apply} />}
        </div>
    );
}

function NicknameCard({ profile, onSaved }: { profile: MemberProfile; onSaved: (p: MemberProfile) => void }) {
    const [value, setValue] = useState(profile.nickname ?? '');
    const [saving, setSaving] = useState(false);
    const problem = nicknameProblem(value);
    const clean = value.replace(/\s+/g, ' ').trim();
    const changed = clean !== (profile.nickname ?? '');
    const shown = clean || profile.names.first_name;
    const save = async () => {
        setSaving(true);
        try {
            onSaved(await send('', 'PUT', { nickname: clean || null }));
            toast.success(clean ? `Listo: te llamaremos ${clean}.` : `Listo: te llamaremos ${profile.names.first_name}.`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar.');
        } finally { setSaving(false); }
    };
    return (
        <Card>
            <Eyebrow>¿Cómo quieres que te llamemos?</Eyebrow>
            <p className="mt-1 text-sm text-[#4B5A50]">Tu apodo aparece en tus saludos de la página, la app y los WhatsApp de SOMA. En las listas del grupo sigue tu nombre completo.</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <label className="sr-only" htmlFor="nickname">Apodo</label>
                <input
                    id="nickname"
                    value={value}
                    maxLength={40}
                    onChange={(event) => setValue(event.target.value)}
                    placeholder={`Tu apodo (si no, ${profile.names.first_name})`}
                    className="min-h-12 flex-1 rounded-2xl border border-[#E4E1D6] bg-[#F6F5F0] px-4 text-base text-[#13251A] outline-none focus:border-[#1E4D2B] focus:bg-white"
                />
                <button type="button" disabled={!changed || !!problem || saving} onClick={() => { void save(); }} className="press min-h-12 rounded-2xl bg-[#1E4D2B] px-5 text-sm font-extrabold text-white disabled:opacity-40">
                    {saving ? 'Guardando…' : 'Guardar'}
                </button>
            </div>
            {problem ? (
                <p className="mt-2 text-sm font-bold text-[#C2412D]">{problem}</p>
            ) : (
                <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#E7EFE6] px-3 py-1 text-sm text-[#1E4D2B]">Así te saludamos: <strong>Hola, {shown}</strong></p>
            )}
        </Card>
    );
}

function DataRow({ icon, label, value, hint, badge, action, onAction }: { icon: ReactNode; label: string; value: string; hint?: string; badge?: string; action?: string; onAction?: () => void }) {
    return (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F6F5F0] text-[#1E4D2B]" aria-hidden="true">{icon}</span>
            <div className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] sm:basis-0">
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#6B776F]">{label}</p>
                <p className="break-words font-bold text-[#13251A]">
                    {value}
                    {badge && <span className="ml-2 rounded-full bg-[#E7EFE6] px-2 py-0.5 align-middle text-xs font-bold text-[#1E4D2B]">{badge}</span>}
                </p>
                {hint && <p className="text-sm text-[#4B5A50]">{hint}</p>}
            </div>
            {action && onAction && (
                <button type="button" onClick={onAction} className="press -my-1 ml-[3.25rem] flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-0 text-sm font-extrabold text-[#1E4D2B] hover:bg-[#E7EFE6] sm:my-0 sm:ml-0 sm:px-3">
                    {action}<ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
            )}
        </li>
    );
}

function RequestRow({ profile, field, icon, value, onAsk, onChanged }: { profile: MemberProfile; field: ProfileField; icon: ReactNode; value: string; onAsk: () => void; onChanged: (p: MemberProfile) => void }) {
    const pending = pendingRequest(profile, field);
    const [busy, setBusy] = useState(false);
    if (!pending) return <DataRow icon={icon} label={FIELD_LABEL[field]} value={value} action={FIELD_ACTION[field]} onAction={onAsk} />;
    const cancel = async () => {
        setBusy(true);
        try { onChanged(await send(`/requests/${pending.id}`, 'DELETE')); toast.success('Solicitud cancelada.'); }
        catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cancelar.'); }
        finally { setBusy(false); }
    };
    return (
        <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F6F5F0] text-[#1E4D2B]" aria-hidden="true">{icon}</span>
            <div className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] sm:basis-0">
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#6B776F]">{FIELD_LABEL[field]}</p>
                <p className="break-words font-bold text-[#13251A]">{value}</p>
                <p className="mt-1 rounded-xl bg-[#F5ECD3] px-3 py-2 text-sm text-[#5B4410]">
                    <strong>En revisión:</strong> pediste «{requestValueText(field, pending.requestedValue)}». La respuesta aparecerá aquí, en tu perfil.
                </p>
            </div>
            <button type="button" disabled={busy} onClick={() => { void cancel(); }} className="press ml-[3.25rem] min-h-11 shrink-0 rounded-xl px-0 text-sm font-bold text-[#C2412D] hover:bg-[#FDF3F1] disabled:opacity-50 sm:ml-0 sm:px-3">Cancelar solicitud</button>
        </li>
    );
}

function HistoryItem({ request }: { request: ProfileRequest }) {
    const tone = request.status === 'approved' ? 'bg-[#E7EFE6] text-[#1E4D2B]' : request.status === 'rejected' ? 'bg-[#FDF3F1] text-[#C2412D]' : 'bg-[#F1EFE7] text-[#4B5A50]';
    return (
        <li className="rounded-2xl bg-[#F6F5F0] px-3 py-2 text-sm">
            <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-bold ${tone}`}>{STATUS_TEXT[request.status]}</span>
            <strong>{FIELD_LABEL[request.field]}:</strong> {requestValueText(request.field, request.requestedValue)}
            {request.resolutionNote && <span className="block text-[#4B5A50]">«{request.resolutionNote}»</span>}
        </li>
    );
}

function AvatarSheet({ profile, initials, onClose, onSaved }: { profile: MemberProfile; initials: string; onClose: () => void; onSaved: (p: MemberProfile) => void }) {
    const [choice, setChoice] = useState<string | null>(profile.avatar);
    const [saving, setSaving] = useState(false);
    const save = async () => {
        setSaving(true);
        try { onSaved(await send('', 'PUT', { avatar: choice })); toast.success('Avatar actualizado.'); onClose(); }
        catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.'); }
        finally { setSaving(false); }
    };
    const option = (id: string | null, label: string, node: ReactNode) => {
        const on = choice === id;
        return (
            <button key={id ?? 'iniciales'} type="button" onClick={() => setChoice(id)} aria-pressed={on} aria-label={label}
                className={`press flex flex-col items-center gap-1 rounded-2xl p-2 text-xs font-bold ${on ? 'bg-[#E7EFE6] text-[#1E4D2B] ring-2 ring-[#1E4D2B]' : 'text-[#4B5A50] hover:bg-[#F6F5F0]'}`}>
                {node}<span>{label}</span>
            </button>
        );
    };
    return (
        <Sheet title="Elige tu avatar" onClose={onClose}>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {option(null, 'Mis iniciales', <MemberAvatar initials={initials} size={64} />)}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {AVATARS.map((avatar) => option(avatar.id, avatar.label, <img src={avatarSrc(avatar.id)} alt="" width={64} height={64} className="rounded-full" />))}
            </div>
            <button type="button" disabled={saving || choice === profile.avatar} onClick={() => { void save(); }} className="press mt-4 min-h-12 w-full rounded-2xl bg-[#1E4D2B] text-sm font-extrabold text-white disabled:opacity-40">
                {saving ? 'Guardando…' : 'Usar este avatar'}
            </button>
        </Sheet>
    );
}

const inputClass = 'min-h-12 w-full rounded-2xl border border-[#E4E1D6] bg-[#F6F5F0] px-4 text-base text-[#13251A] outline-none focus:border-[#1E4D2B] focus:bg-white';

function Field({ label, children }: { label: string; children: ReactNode }) {
    return <label className="block text-sm font-bold text-[#4B5A50]"><span className="mb-1 block">{label}</span>{children}</label>;
}

function SubmitButton({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
    return <button type="submit" disabled={busy || disabled} className="press mt-4 min-h-12 w-full rounded-2xl bg-[#1E4D2B] text-sm font-extrabold text-white disabled:opacity-40">{busy ? 'Un momento…' : children}</button>;
}

function EmailSheet({ profile, onClose, onSaved }: { profile: MemberProfile; onClose: () => void; onSaved: (p: MemberProfile) => void }) {
    const [email, setEmail] = useState(profile.email ?? '');
    const [busy, setBusy] = useState(false);
    const submit = async () => {
        setBusy(true);
        try { onSaved(await send('', 'PUT', { email })); toast.success('Correo actualizado.'); onClose(); }
        catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.'); }
        finally { setBusy(false); }
    };
    return (
        <Sheet title="Tu correo" onClose={onClose}>
            <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
                <Field label="Correo"><input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} /></Field>
                <SubmitButton busy={busy} disabled={!email.trim() || email.trim().toLowerCase() === (profile.email ?? '').toLowerCase()}>Guardar correo</SubmitButton>
            </form>
        </Sheet>
    );
}

function PhoneSheet({ profile, onClose, onSaved }: { profile: MemberProfile; onClose: () => void; onSaved: (p: MemberProfile) => void }) {
    const [phone, setPhone] = useState(profile.pendingPhone?.phone ?? '');
    const [changeId, setChangeId] = useState<string | null>(profile.pendingPhone?.changeId ?? null);
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [wait, setWait] = useState(0);
    useEffect(() => {
        if (wait <= 0) return;
        const timer = setTimeout(() => setWait((w) => w - 1), 1000);
        return () => clearTimeout(timer);
    }, [wait]);
    const start = async () => {
        setBusy(true);
        try {
            const response = await fetch('/api/user/profile/phone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) });
            if (!response.ok) throw new Error(await errorText(response, 'No pudimos enviar el código.'));
            const body = await response.json();
            setChangeId(body.changeId); setPhone(body.phone); setCode(''); setWait(Number(body.resendAfter) || 60);
            toast.success('Te enviamos un código por WhatsApp a tu número nuevo.');
        } catch (e) { toast.error(e instanceof Error ? e.message : 'No pudimos enviar el código.'); }
        finally { setBusy(false); }
    };
    const verify = async () => {
        if (!changeId) return;
        setBusy(true);
        try { onSaved(await send('/phone/verify', 'POST', { changeId, code })); toast.success('Listo: tu WhatsApp quedó cambiado.'); onClose(); }
        catch (e) { toast.error(e instanceof Error ? e.message : 'No pudimos verificar el código.'); }
        finally { setBusy(false); }
    };
    return (
        <Sheet title="Cambiar tu WhatsApp" onClose={onClose}>
            {!changeId ? (
                <form onSubmit={(event) => { event.preventDefault(); void start(); }}>
                    <p className="mb-3 text-sm text-[#4B5A50]">Te enviaremos un código a tu número <strong>nuevo</strong>. Hasta que lo escribas, tus avisos siguen llegando al {phoneText(profile.telefono)}.</p>
                    <Field label="Tu número nuevo"><input inputMode="tel" autoComplete="tel" placeholder="09…" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+ ]/g, '').slice(0, 16))} className={inputClass} /></Field>
                    <SubmitButton busy={busy} disabled={phone.replace(/\D/g, '').length < 9}>Enviarme el código</SubmitButton>
                </form>
            ) : (
                <form onSubmit={(event) => { event.preventDefault(); void verify(); }}>
                    <p className="mb-3 text-sm text-[#4B5A50]">Escribe el código de 6 números que llegó por WhatsApp al <strong>{phoneText(phone)}</strong>. Vence en 10 minutos.</p>
                    <Field label="Código"><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={`${inputClass} text-center font-display text-2xl tracking-[0.4em]`} /></Field>
                    <SubmitButton busy={busy} disabled={code.length !== 6}>Confirmar mi número</SubmitButton>
                    <div className="mt-2 flex justify-between text-sm">
                        <button type="button" onClick={() => { setChangeId(null); setCode(''); }} className="min-h-11 px-2 font-bold text-[#4B5A50]">Otro número</button>
                        <button type="button" disabled={wait > 0 || busy} onClick={() => { void start(); }} className="min-h-11 px-2 font-bold text-[#1E4D2B] disabled:text-[#A7AFA9]">{wait > 0 ? `Reenviar en ${wait} s` : 'Reenviar código'}</button>
                    </div>
                </form>
            )}
        </Sheet>
    );
}

function PasswordSheet({ profile, onClose }: { profile: MemberProfile; onClose: () => void }) {
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const checks = passwordChecks(next, confirm, profile.cedula);
    const submit = async () => {
        setBusy(true);
        try {
            const response = await fetch('/api/auth/change-password', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cedula: profile.cedula, currentPassword: current, newPassword: next }),
            });
            if (!response.ok) throw new Error(await errorText(response, 'No se pudo cambiar la contraseña.'));
            // Cambiarla cierra la sesión: se vuelve a entrar con la nueva sin pedírsela otra vez.
            const login = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: profile.cedula, password: next }) });
            const body = login.ok ? await login.json() : null;
            const stored = storedUserFrom(body?.user);
            if (stored) { localStorage.setItem('soma_user', JSON.stringify(stored)); window.dispatchEvent(new Event(STORED_USER_EVENT)); }
            toast.success('Tu contraseña quedó cambiada.');
            onClose();
        } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cambiar la contraseña.'); }
        finally { setBusy(false); }
    };
    return (
        <Sheet title="Cambiar contraseña" onClose={onClose}>
            <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="space-y-3">
                <Field label="Contraseña actual"><input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} /></Field>
                <Field label="Contraseña nueva"><input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} /></Field>
                <Field label="Repite la contraseña nueva"><input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} /></Field>
                <ul className="space-y-1 text-sm">
                    {checks.map((check) => <li key={check.id} className={check.ok ? 'text-[#1E4D2B]' : 'text-[#6B776F]'}>{check.ok ? '✓' : '○'} {check.label}</li>)}
                </ul>
                <SubmitButton busy={busy} disabled={!current || !passwordReady(next, confirm, profile.cedula)}>Cambiar contraseña</SubmitButton>
            </form>
        </Sheet>
    );
}

function RequestSheet({ profile, field, onClose, onSaved }: { profile: MemberProfile; field: ProfileField; onClose: () => void; onSaved: (p: MemberProfile) => void }) {
    const [value, setValue] = useState<Record<string, string>>((): Record<string, string> => {
        switch (field) {
            case 'fecha_nacimiento': return { fecha_nacimiento: /^\d{4}-\d{2}-\d{2}/.test(profile.fechaNacimiento || '') ? String(profile.fechaNacimiento).slice(0, 10) : '' };
            case 'sexo': return { sexo: profile.sexo ?? '' };
            case 'nombres': return { first_name: profile.names.first_name, middle_name: profile.names.middle_name ?? '', last_name: profile.names.last_name, second_last_name: profile.names.second_last_name ?? '' };
            case 'cedula': return { cedula: profile.cedula };
        }
    });
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const set = (key: string) => (event: { target: { value: string } }) => setValue((v) => ({ ...v, [key]: event.target.value }));
    const submit = async () => {
        setBusy(true);
        try {
            onSaved(await send('/requests', 'POST', { field, value, note: note.trim() || undefined }));
            toast.success('Solicitud enviada. La administración la revisará.');
            onClose();
        } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo enviar.'); }
        finally { setBusy(false); }
    };
    const correction = field === 'nombres' || field === 'cedula';
    return (
        <Sheet title={`${correction ? 'Corregir' : 'Cambiar'} ${FIELD_LABEL[field].toLowerCase()}`} onClose={onClose}>
            <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="space-y-3">
                <p className="text-sm text-[#4B5A50]">{correction ? 'Escribe el dato correcto. La administración lo comparará con tu documento antes de cambiarlo.' : 'La administración revisará el cambio antes de guardarlo.'}</p>
                {field === 'fecha_nacimiento' && <Field label="Fecha de nacimiento"><input type="date" value={value.fecha_nacimiento} onChange={set('fecha_nacimiento')} className={inputClass} /></Field>}
                {field === 'sexo' && (
                    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Sexo">
                        {(['F', 'M'] as const).map((s) => (
                            <button key={s} type="button" role="radio" aria-checked={value.sexo === s} onClick={() => setValue({ sexo: s })}
                                className={`press min-h-12 rounded-2xl text-sm font-extrabold ${value.sexo === s ? 'bg-[#1E4D2B] text-white' : 'bg-[#F6F5F0] text-[#13251A]'}`}>{sexoText(s)}</button>
                        ))}
                    </div>
                )}
                {field === 'nombres' && (
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Primer nombre"><input value={value.first_name} onChange={set('first_name')} className={inputClass} /></Field>
                        <Field label="Segundo nombre"><input value={value.middle_name} onChange={set('middle_name')} className={inputClass} /></Field>
                        <Field label="Primer apellido"><input value={value.last_name} onChange={set('last_name')} className={inputClass} /></Field>
                        <Field label="Segundo apellido"><input value={value.second_last_name} onChange={set('second_last_name')} className={inputClass} /></Field>
                    </div>
                )}
                {field === 'cedula' && <Field label="Cédula"><input inputMode="numeric" maxLength={10} value={value.cedula} onChange={(e) => setValue({ cedula: e.target.value.replace(/\D/g, '').slice(0, 10) })} className={inputClass} /></Field>}
                <Field label="Comentario para la administración (opcional)"><textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputClass} py-3`} /></Field>
                <SubmitButton busy={busy}>Enviar solicitud</SubmitButton>
            </form>
        </Sheet>
    );
}

/** «Eliminar mi cuenta» (docs/eliminar-cuenta.md): la pide el socio, la atiende la administración. */
function DeleteAccountCard({ profile, onAsk, onChanged }: { profile: MemberProfile; onAsk: () => void; onChanged: (p: MemberProfile) => void }) {
    const status = deletionStatusView(profile.deletionRequest);
    const [busy, setBusy] = useState(false);
    const cancel = async () => {
        if (!profile.deletionRequest) return;
        if (!(await somaConfirm({ title: '¿Cancelar el pedido?', message: 'Tu cuenta seguirá activa.', confirmText: 'Sí, cancelar' }))) return;
        setBusy(true);
        try { onChanged(await send(`/deletion/${profile.deletionRequest.id}`, 'DELETE')); toast.success('Cancelaste el pedido.'); }
        catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cancelar.'); }
        finally { setBusy(false); }
    };
    return (
        <Card>
            <Eyebrow>Tu cuenta</Eyebrow>
            {status && (
                <div className={`mt-2 rounded-2xl p-3 text-sm ${status.tone === 'pending' ? 'bg-[#FDF3F1] text-[#7A2A1D]' : 'bg-[#F6F5F0] text-[#4B5A50]'}`}>
                    <p className="font-bold">{status.title}</p>
                    <p>{status.text}</p>
                    {status.canCancel && (
                        <button type="button" disabled={busy} onClick={() => { void cancel(); }} className="press mt-2 min-h-11 rounded-xl border border-[#E4E1D6] bg-white px-4 text-sm font-bold text-[#13251A] disabled:opacity-50">
                            Cancelar el pedido
                        </button>
                    )}
                </div>
            )}
            {!status?.canCancel && (
                <button type="button" onClick={onAsk} className="press mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-[#C2412D] hover:bg-[#FDF3F1]">
                    <UserX className="h-4 w-4" aria-hidden="true" /> Eliminar mi cuenta
                </button>
            )}
        </Card>
    );
}

function DeleteAccountSheet({ onClose, onSaved }: { onClose: () => void; onSaved: (p: MemberProfile) => void }) {
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const submit = async () => {
        setBusy(true);
        try {
            onSaved(await send('/deletion', 'POST', reason.trim() ? { reason: reason.trim() } : {}));
            toast.success('Recibimos tu pedido.');
            onClose();
        } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo enviar.'); }
        finally { setBusy(false); }
    };
    return (
        <Sheet title="Eliminar mi cuenta" onClose={onClose}>
            <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
                <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-[#4B5A50]">
                    {DELETION_EXPLAINER.map((line) => <li key={line}>{line}</li>)}
                </ul>
                <Field label="¿Por qué te vas? (opcional)">
                    <textarea value={reason} maxLength={DELETION_REASON_MAX} rows={3} onChange={(e) => setReason(e.target.value)} className={`${inputClass} py-3`} />
                </Field>
                <button type="submit" disabled={busy} className="press mt-4 min-h-12 w-full rounded-2xl bg-[#C2412D] text-sm font-extrabold text-white disabled:opacity-40">
                    {busy ? 'Un momento…' : 'Pedir que eliminen mi cuenta'}
                </button>
            </form>
        </Sheet>
    );
}
