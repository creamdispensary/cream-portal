// All store time logic is America/New_York. Dates are plain "YYYY-MM-DD" strings so that
// calendar math never drifts with the server's timezone.
export const TZ = "America/New_York";

/** First day of a known pay period. Pay periods are 14 days: Nov 2-15, Nov 16-29, Nov 30-Dec 13, ... */
export const PAY_PERIOD_ANCHOR = "2026-11-02";

export const pad = (n: number) => String(n).padStart(2, "0");

const dtf = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function nyParts(d: Date) {
  const o: Record<string, number> = {};
  for (const p of dtf.formatToParts(d)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour, min: o.minute, s: o.second };
}

/** The New York calendar date (YYYY-MM-DD) of an instant. */
export function toNYDate(d: Date): string {
  const p = nyParts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

function offsetMinutes(utcMs: number): number {
  const p = nyParts(new Date(utcMs));
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

/** Convert a New York wall-clock date/time into a UTC instant (DST-safe). */
export function nyLocalToUtc(dateStr: string, hh = 0, mm = 0): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let ms = guess - offsetMinutes(guess) * 60000;
  ms = guess - offsetMinutes(ms) * 60000;
  return new Date(ms);
}

/** [start, end) of a New York calendar day as UTC instants. */
export function dayBoundsUtc(dateStr: string): [Date, Date] {
  return [nyLocalToUtc(dateStr), nyLocalToUtc(addDays(dateStr, 1))];
}

export function rangeBoundsUtc(start: string, end: string): [Date, Date] {
  return [nyLocalToUtc(start), nyLocalToUtc(addDays(end, 1))];
}

export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function daysBetween(a: string, b: string): number {
  const f = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((f(b) - f(a)) / 86400000);
}

/** 0 = Sunday ... 6 = Saturday */
export function weekdayOf(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function mondayOf(dateStr: string): string {
  const wd = weekdayOf(dateStr);
  return addDays(dateStr, -((wd + 6) % 7));
}

export type DateRange = { start: string; end: string };

export function payPeriodFor(dateStr: string, anchor = PAY_PERIOD_ANCHOR): DateRange {
  const diff = daysBetween(anchor, dateStr);
  const idx = Math.floor(diff / 14);
  const start = addDays(anchor, idx * 14);
  return { start, end: addDays(start, 13) };
}

export function shiftPayPeriod(p: DateRange, n: number): DateRange {
  const start = addDays(p.start, 14 * n);
  return { start, end: addDays(start, 13) };
}

export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return addDays(s, 0) === s;
}

export function fmtHours(minutes: number): string {
  return (minutes / 60).toFixed(2);
}

export function fmtDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h}h ${pad(m)}m`;
}

export function fmtTime(d: Date): string {
  return d.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
}

export function fmtDateTime(d: Date): string {
  return d.toLocaleString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function fmtDateLong(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function minutesToLabel(min: number): string {
  const h24 = Math.floor(min / 60) % 24;
  const m = min % 60;
  const ap = h24 >= 12 ? "pm" : "am";
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h}${ap}` : `${h}:${pad(m)}${ap}`;
}

export function todayNY(now = new Date()): string {
  return toNYDate(now);
}

/** "11/21/2026 - 8:30 am" in New York time. */
export function fmtClock(d: Date): string {
  const p = nyParts(d);
  return `${pad(p.m)}/${pad(p.d)}/${p.y} - ${p.h % 12 || 12}:${pad(p.min)} ${p.h >= 12 ? "pm" : "am"}`;
}

/** Seconds as H:MM:SS, e.g. 25284 -> "7:01:24". */
export function fmtHms(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
