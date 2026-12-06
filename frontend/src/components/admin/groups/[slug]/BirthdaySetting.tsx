'use client';

import { useCallback, useEffect, useState } from 'react';
import { Cake } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { formatMemberName } from '@/lib/memberName';
import WhatsAppMessagePreview from '@/components/ui/WhatsAppMessagePreview';
import ModuleCard from '@/components/admin/ModuleCard';
import { EffectRow, GoldSwitch, SettingDialog, SettingHero, SettingNote, SettingPanel } from './config/brand';

interface UpcomingBirthday {
    userId: string;
    firstName: string;
    middleName: string | null;
    lastName: string;
    secondLastName: string | null;
    inDays: number;
    date: string;
}

interface BirthdayStatus {
    enabled: boolean;
    today: string;
    upcoming: UpcomingBirthday[];
    withoutBirthDate: number;
    sentThisYear: number;
    preview: string;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const when = (days: number) => days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : `En ${days} días`;
const fullName = (b: UpcomingBirthday) => formatMemberName({ first_name: b.firstName, middle_name: b.middleName, last_name: b.lastName, second_last_name: b.secondLastName }).toLowerCase();

/**
 * «Cumpleaños» en Configuración del grupo (docs/cumpleanos.md): encendida, el día del cumpleaños
 * cada socio recibe un saludo por WhatsApp; si sus avisos van a un responsable, el responsable
 * recibe «Hoy cumple años…». Muestra quién cumple en los próximos 30 días.
 */
export default function BirthdaySetting({ groupId }: { groupId: string }) {
    const [status, setStatus] = useState<BirthdayStatus | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);
    const url = `/api/admin/groups/${encodeURIComponent(groupId)}/birthdays`;

    const load = useCallback(async () => {
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            setStatus(await res.json() as BirthdayStatus);
            setFailed(false);
        } catch { setFailed(true); }
    }, [url]);
    useEffect(() => { void load(); }, [load]);

    async function toggle() {
        if (!status || busy) return;
        setBusy(true);
        try {
            const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !status.enabled }) });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo guardar'));
            toast.success(status.enabled ? 'Felicitaciones apagadas' : 'Felicitaciones encendidas');
            await load();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar');
        } finally { setBusy(false); }
    }

    const todayList = status?.upcoming.filter((b) => b.inDays === 0) ?? [];
    const next = status?.upcoming.filter((b) => b.inDays > 0) ?? [];
    const label = failed ? 'Sin datos' : !status ? 'Consultando…'
        : !status.enabled ? 'Apagada'
        : todayList.length ? `Hoy: ${todayList.length}` : next.length ? `${when(next[0].inDays)}` : 'Encendida';

    return <>
        <ModuleCard title="Cumpleaños" icon={Cake} enabled={!!status?.enabled}
            description="Un saludo por WhatsApp el día del cumpleaños de cada socio."
            statusLabel={label} onClick={() => setOpen(true)} />
        {open && <SettingDialog label="Cumpleaños" onClose={() => setOpen(false)}>
            <section aria-labelledby="birthdays-title" className="flex w-full flex-col gap-3 text-[#13251A]">
                <SettingHero id="birthdays-title" icon={<Cake size={24} />} title="Cumpleaños" active={!!status?.enabled}
                    status={!status ? 'Consultando…' : status.enabled ? `Encendida · ${status.sentThisYear} saludos este año` : 'Apagada: no se envía ningún saludo'}
                    action={status && <GoldSwitch checked={status.enabled} disabled={busy} labelledBy="birthdays-title" onClick={() => void toggle()} />} />

                {status && <SettingPanel label="Próximos 30 días">
                    {status.upcoming.length === 0 ? <p className="text-sm text-[#4B5A50]">Nadie cumple años en los próximos 30 días.</p>
                        : <ul className="flex flex-col divide-y divide-[#EEF1EE]">
                            {status.upcoming.map((b) => (
                                <li key={b.userId} className="flex items-center gap-3 py-2">
                                    <span aria-hidden="true" className={`flex size-11 shrink-0 flex-col items-center justify-center rounded-xl leading-none ${b.inDays === 0 ? 'bg-[#C9A24A] text-[#1E2A12]' : 'bg-[#EEF4EF] text-[#1E4D2B]'}`}>
                                        <span className="font-display text-base font-extrabold">{Number(b.date.slice(8, 10))}</span>
                                        <span className="text-[11px] font-bold uppercase">{MONTHS[Number(b.date.slice(5, 7)) - 1]}</span>
                                    </span>
                                    <span className="min-w-0 flex-1 text-sm font-bold capitalize">{fullName(b)}</span>
                                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold ${b.inDays === 0 ? 'bg-[#F5ECD3] text-[#5B430C]' : 'bg-[#EEF4EF] text-[#1E4D2B]'}`}>{when(b.inDays)}</span>
                                </li>
                            ))}
                        </ul>}
                </SettingPanel>}

                <SettingPanel label="Cómo funciona">
                    <EffectRow glyph="1" title="Un saludo al año" text="Sale el día del cumpleaños desde las 8:00. Si la persona está en dos grupos, recibe uno solo." />
                    <EffectRow glyph="→" title="Igual que los avisos" text="Si sus avisos le llegan a un responsable (por ejemplo, la mamá de un niño), el responsable recibe «Hoy cumple años…» para saludarlo de parte de SOMA." bg="#F5ECD3" fg="#7A5B12" />
                    <EffectRow glyph="29" title="Nacidos un 29 de febrero" text="En los años que no son bisiestos se les saluda el 28." bg="#D6E1F2" fg="#1B3B6E" />
                </SettingPanel>

                {status && <SettingPanel label="Así le llega al socio">
                    <WhatsAppMessagePreview message={status.preview} className="rounded-2xl bg-[#E7F3E4] p-4 text-sm leading-relaxed text-[#13251A]" />
                </SettingPanel>}

                {status && status.withoutBirthDate > 0 && <SettingNote tone="lock">
                    {status.withoutBirthDate === 1 ? '1 socio no tiene fecha de nacimiento: no recibirá saludo' : `${status.withoutBirthDate} socios no tienen fecha de nacimiento: no recibirán saludo`} hasta que se registre en Editar usuario.
                </SettingNote>}
                {failed && <SettingNote tone="lock">No se pudo consultar. Recarga la página.</SettingNote>}
            </section>
        </SettingDialog>}
    </>;
}
