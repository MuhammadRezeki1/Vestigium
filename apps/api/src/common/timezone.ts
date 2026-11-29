/**
 * Utilitas batas hari lokal berbasis zona IANA tanpa dependensi tanggal
 * eksternal. Semua hasil akhir adalah instant UTC.
 */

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
    if (part.type !== 'literal') {
      values[part.type] = Number(part.value);
    }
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

/**
 * Konversi komponen waktu lokal zona tertentu menjadi instant UTC. Iterasi
 * offset menangani transisi DST; waktu yang hilang digeser ke instant valid
 * pertama sesudah gap sesuai kebijakan dokumen.
 */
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

  for (let index = 0; index < 4; index += 1) {
    const offset = offsetMsAt(timeZone, new Date(guess));
    const next = target - offset;
    if (next === guess) break;
    guess = next;
  }

  return new Date(guess);
}

export function parseLocalDate(localDate: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) {
    throw new Error(`Invalid local date: ${localDate}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function addLocalDays(localDate: string, days: number): string {
  const { year, month, day } = parseLocalDate(localDate);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

export function todayInZone(timeZone: string, now = new Date()): string {
  const parts = getZonedParts(now, timeZone);
  return `${parts.year.toString().padStart(4, '0')}-${parts.month
    .toString()
    .padStart(2, '0')}-${parts.day.toString().padStart(2, '0')}`;
}

/**
 * Batas setengah-terbuka [start, end) satu hari lokal dalam UTC.
 */
export function localDayBoundsUtc(localDate: string, timeZone: string) {
  const { year, month, day } = parseLocalDate(localDate);
  const nextDate = addLocalDays(localDate, 1);
  const next = parseLocalDate(nextDate);

  const start = zonedTimeToUtc(year, month, day, 0, 0, 0, timeZone);
  const end = zonedTimeToUtc(next.year, next.month, next.day, 0, 0, 0, timeZone);

  return { startUtc: start, endUtc: end };
}

/**
 * Rentang hari lokal inklusif [fromLocalDate, toLocalDate] sebagai UTC.
 */
export function localDateRangeUtc(fromLocalDate: string, toLocalDate: string, timeZone: string) {
  const start = localDayBoundsUtc(fromLocalDate, timeZone).startUtc;
  const end = localDayBoundsUtc(toLocalDate, timeZone).endUtc;
  return { startUtc: start, endUtc: end };
}

/**
 * Hari ISO 1..7 (Senin..Minggu) untuk tanggal lokal.
 */
/**
 * Instant UTC berikutnya untuk jadwal mingguan lokal. Iterasi maksimal 8 hari
 * untuk menangani hari ini yang sudah lewat.
 */
export function nextRunAtUtc(
  weekdays: number[],
  localTime: string,
  timeZone: string,
  now = new Date()
): Date | null {
  if (!weekdays.length) return null;
  const [hour, minute] = localTime.split(':').map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;

  const today = todayInZone(timeZone, now);

  for (let offset = 0; offset <= 7; offset += 1) {
    const localDate = addLocalDays(today, offset);
    if (!weekdays.includes(isoWeekday(localDate))) continue;

    const { year, month, day } = parseLocalDate(localDate);
    const candidate = zonedTimeToUtc(year, month, day, hour, minute, 0, timeZone);
    if (candidate.getTime() > now.getTime()) {
      return candidate;
    }
  }

  return null;
}

export function isoWeekday(localDate: string): number {
  const { year, month, day } = parseLocalDate(localDate);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}
