// Working-day helpers. "Today" is always the calendar day in India (Asia/Kolkata, UTC+5:30, no DST).
// Sunday is treated as a holiday (spec §12 open question; prototype v2 does the same).

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86400000;

/** YYYY-MM-DD for the IST calendar day containing `at`. */
export function istDate(at: Date = new Date()): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The instant an IST calendar day (YYYY-MM-DD) starts. */
export function istDayStart(day: string): Date {
  return new Date(Date.parse(`${day}T00:00:00Z`) - IST_OFFSET_MS);
}

/** Start of the next IST day, i.e. the end of `day`. */
export function istDayEnd(day: string): Date {
  return new Date(istDayStart(day).getTime() + DAY_MS);
}

const isSunday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;

/** Adds working days (skipping Sundays). n may be negative. */
export function addWorkDays(day: string, n: number): string {
  let d = Date.parse(`${day}T00:00:00Z`);
  const step = n < 0 ? -1 : 1;
  for (let left = Math.abs(n); left > 0;) {
    d += step * DAY_MS;
    if (!isSunday(new Date(d).toISOString().slice(0, 10))) left--;
  }
  return new Date(d).toISOString().slice(0, 10);
}

/** The next calendar day, Sunday included (appointments can be on any day). */
export const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/** "05 Dec 2026 (Saturday)" */
export function formatDay(day: string, withWeekday = false): string {
  const d = new Date(`${day}T00:00:00Z`);
  const s = d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  return withWeekday ? `${s} (${d.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })})` : s;
}
