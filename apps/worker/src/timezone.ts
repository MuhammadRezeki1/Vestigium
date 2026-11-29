export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const values: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }

  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour === 24 ? 0 : values.hour,
    minute: values.minute,
    second: values.second,
  };
}

function offsetMsAt(timeZone: string, instant: Date): number {
  const p = getZonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - instant.getTime();
}

export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = target;
  for (let i = 0; i < 4; i += 1) {
    const offset = offsetMsAt(timeZone, new Date(guess));
    const next = target - offset;
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

export function todayInZone(timeZone: string, now = new Date()): string {
  const p = getZonedParts(now, timeZone);
  return `${p.year.toString().padStart(4, '0')}-${p.month
    .toString()
    .padStart(2, '0')}-${p.day.toString().padStart(2, '0')}`;
}

export function addLocalDays(localDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) throw new Error(`Invalid local date: ${localDate}`);
  const shifted = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days)
  );
  return shifted.toISOString().slice(0, 10);
}

export function localDayBoundsUtc(localDate: string, timeZone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) throw new Error(`Invalid local date: ${localDate}`);
  const nextDate = addLocalDays(localDate, 1);
  const nextMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(nextDate)!;

  const startUtc = zonedTimeToUtc(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    0,
    0,
    0,
    timeZone
  );
  const endUtc = zonedTimeToUtc(
    Number(nextMatch[1]),
    Number(nextMatch[2]),
    Number(nextMatch[3]),
    0,
    0,
    0,
    timeZone
  );

  return { startUtc, endUtc };
}

export function isoWeekday(localDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) throw new Error(`Invalid local date: ${localDate}`);
  const weekday = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  ).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

export function localTimeParts(localTime: string): { hour: number; minute: number } {
  const [hour, minute] = localTime.split(':').map(Number);
  return { hour, minute };
}
