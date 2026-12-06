// Felicitaciones de cumpleaños (docs/cumpleanos.md): reglas puras, sin base de datos.
import { hello, safeInline, title } from '../messaging/message-catalog';
import { joinNames } from '../messaging/recipients';

export interface BirthdayConfig { enabled: boolean }

export function birthdayConfig(config: { birthdays?: unknown } | null | undefined): BirthdayConfig {
    const raw = (config?.birthdays ?? {}) as { enabled?: unknown };
    return { enabled: raw.enabled === true };
}

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Mes y día (MM-DD) de una fecha de nacimiento YYYY-MM-DD, o null si no es válida. */
export function birthMonthDay(birthDate: string | null | undefined): string | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((birthDate || '').trim());
    if (!m) return null;
    const month = Number(m[2]), day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${m[2]}-${m[3]}`;
}

/**
 * Día (YYYY-MM-DD) en que se celebra en `year`: quien nació un 29 de febrero lo celebra el 28
 * en los años que no son bisiestos.
 */
export function celebrationDate(birthDate: string | null | undefined, year: number): string | null {
    const md = birthMonthDay(birthDate);
    if (!md) return null;
    return md === '02-29' && !isLeap(year) ? `${year}-02-28` : `${year}-${md}`;
}

/** ¿Hoy (YYYY-MM-DD de Ecuador) es su cumpleaños? */
export function isBirthdayOn(birthDate: string | null | undefined, today: string): boolean {
    return celebrationDate(birthDate, Number(today.slice(0, 4))) === today;
}

const dayNumber = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86_400_000;

/** Fecha (YYYY-MM-DD) de su próximo cumpleaños, hoy incluido; null sin fecha válida. */
export function nextBirthdayDate(birthDate: string | null | undefined, today: string): string | null {
    const year = Number(today.slice(0, 4));
    const thisYear = celebrationDate(birthDate, year);
    if (!thisYear) return null;
    return dayNumber(thisYear) >= dayNumber(today) ? thisYear : celebrationDate(birthDate, year + 1);
}

/** Días que faltan para su próximo cumpleaños (0 = hoy), o null sin fecha válida. */
export function daysUntilBirthday(birthDate: string | null | undefined, today: string): number | null {
    const next = nextBirthdayDate(birthDate, today);
    return next === null ? null : dayNumber(next) - dayNumber(today);
}

/** Variante estable por persona y año: los mensajes no se leen idénticos cada año. */
function pick<T>(options: T[], seed: string): T {
    let h = 0;
    for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return options[h % options.length];
}

const WISHES = [
    'Toda la familia SOMA te desea un feliz cumpleaños. Que este nuevo año venga con salud, alegría y metas cumplidas.',
    '¡Feliz cumpleaños! Gracias por ser parte de SOMA. Que tengas un día lleno de cariño y un año de muchos logros.',
    'Hoy celebramos contigo. ¡Feliz cumpleaños! Que la salud y la alegría te acompañen todo este nuevo año.',
    '¡Muchas felicidades en tu día! En SOMA nos alegra caminar contigo. Que sea un año de bendiciones y buenos ahorros.',
];

/** Al socio, en su propio WhatsApp. */
export function buildBirthdayMessage(input: { firstName: string; seed: string }): string {
    return [
        title('¡Feliz cumpleaños!'),
        hello(input.firstName),
        pick(WISHES, input.seed),
    ].join('\n\n');
}

/**
 * A quien recibe los avisos de otra persona (jefe de familia o responsable): «Hoy cumple años
 * Eva», o «Hoy cumplen años Eva y Luis» si son varios el mismo día.
 */
export function buildBirthdayRelayMessage(input: { recipientName: string; people: Array<{ firstName: string; sexo?: string | null }> }): string {
    const names = joinNames(input.people.map((p) => safeInline(p.firstName, 'tu familiar')));
    const one = input.people.length === 1;
    const greet = !one ? 'salúdalos' : input.people[0].sexo === 'F' ? 'salúdala' : input.people[0].sexo === 'M' ? 'salúdalo' : 'salúdale';
    return [
        title('Cumpleaños'),
        `Hola, ${safeInline(input.recipientName, 'socio')}.`,
        `Hoy ${one ? 'cumple' : 'cumplen'} años *${names}*. Por favor, ${greet} de parte de toda la familia SOMA y ${one ? 'dale' : 'dales'} un abrazo.`,
        `¡Que tenga${one ? '' : 'n'} un año lleno de salud y alegría!`,
    ].join('\n\n');
}
