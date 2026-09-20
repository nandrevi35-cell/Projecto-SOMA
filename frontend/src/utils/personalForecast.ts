export type PersonalRecurrenceForecast = {
  id: string;
  kind: "income" | "expense";
  frequency: string;
  amount: string | number;
  description: string;
  start_on: string;
  end_on?: string | null;
  day_of_month?: number | null;
  day_of_week?: number | null;
};

export type ForecastOccurrence = {
  recurrenceId: string;
  kind: "income" | "expense";
  amount: number;
  description: string;
  date: string;
};

const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const parseDate = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00Z`);
const validDate = (value: Date) => !Number.isNaN(value.getTime());

export function recurrenceOccurrencesInMonth(
  recurrence: PersonalRecurrenceForecast,
  month: string,
): ForecastOccurrence[] {
  if (!/^\d{4}-\d{2}$/.test(month)) return [];
  const [year, monthNumber] = month.split("-").map(Number);
  const start = parseDate(recurrence.start_on);
  const end = recurrence.end_on ? parseDate(recurrence.end_on) : null;
  if (!validDate(start) || (end && !validDate(end))) return [];

  const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1, 12));
  const monthEnd = new Date(Date.UTC(year, monthNumber, 0, 12));
  if (start > monthEnd || (end && end < monthStart)) return [];

  const amount = Number(recurrence.amount);
  if (!Number.isFinite(amount) || amount <= 0) return [];
  const occurrence = (date: Date): ForecastOccurrence => ({
    recurrenceId: recurrence.id,
    kind: recurrence.kind,
    amount,
    description: recurrence.description,
    date: dateKey(date),
  });
  const withinRule = (date: Date) => date >= start && (!end || date <= end);

  if (recurrence.frequency === "weekly") {
    const targetDay = Number(recurrence.day_of_week);
    if (!Number.isInteger(targetDay) || targetDay < 0 || targetDay > 6) return [];
    const first = new Date(monthStart);
    first.setUTCDate(first.getUTCDate() + ((targetDay - first.getUTCDay() + 7) % 7));
    const result: ForecastOccurrence[] = [];
    for (let date = first; date <= monthEnd; date.setUTCDate(date.getUTCDate() + 7)) {
      if (withinRule(date)) result.push(occurrence(date));
    }
    return result;
  }

  const preferredDay = Math.max(1, Math.min(31, Number(recurrence.day_of_month || start.getUTCDate())));
  if (recurrence.frequency === "yearly" && start.getUTCMonth() !== monthNumber - 1) return [];
  const date = new Date(Date.UTC(year, monthNumber - 1, Math.min(preferredDay, monthEnd.getUTCDate()), 12));
  return withinRule(date) ? [occurrence(date)] : [];
}

export function personalForecast(
  recurrences: PersonalRecurrenceForecast[],
  month: string,
) {
  const occurrences = recurrences
    .flatMap((recurrence) => recurrenceOccurrencesInMonth(recurrence, month))
    .sort((a, b) => a.date.localeCompare(b.date) || a.description.localeCompare(b.description));
  const income = occurrences
    .filter((item) => item.kind === "income")
    .reduce((sum, item) => sum + item.amount, 0);
  const expense = occurrences
    .filter((item) => item.kind === "expense")
    .reduce((sum, item) => sum + item.amount, 0);
  return { occurrences, income, expense, net: income - expense };
}
