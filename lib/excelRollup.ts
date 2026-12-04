import { payPeriodFor } from "./time";

/** "2026-12-02" -> "2026-12" */
export const monthKey = (date: string) => date.slice(0, 7);

/** "2026-12" -> "December 2026" */
export const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

/** The pay period a date falls in, as "2026-11-02 to 2026-11-15". */
export const periodLabel = (date: string) => {
  const p = payPeriodFor(date);
  return `${p.start} to ${p.end}`;
};

export type MonthRow = { month: string; name: string; hours: number; daysWorked: number; sickHours: number; ptoHours: number; timeOffDays: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Tallies attendance per employee per calendar month (newest month first, then by name).
 * Hours here are straight clock hours: overtime and pay are worked out per pay period, because
 * pay periods and overtime weeks do not line up with calendar months.
 */
export function rollupByMonth(i: {
  entries: { name: string; date: string; minutes: number }[];
  sick: { name: string; date: string; kind: string; hours: number }[];
  offDays: { name: string; date: string }[];
}): MonthRow[] {
  const map = new Map<string, MonthRow & { dates: Set<string> }>();
  const row = (month: string, name: string) => {
    const k = `${month}|${name}`;
    let r = map.get(k);
    if (!r) { r = { month, name, hours: 0, daysWorked: 0, sickHours: 0, ptoHours: 0, timeOffDays: 0, dates: new Set() }; map.set(k, r); }
    return r;
  };
  for (const e of i.entries) {
    const r = row(monthKey(e.date), e.name);
    r.hours += e.minutes / 60;
    if (e.minutes > 0) r.dates.add(e.date);
  }
  for (const s of i.sick) {
    const r = row(monthKey(s.date), s.name);
    if (s.kind === "SICK") r.sickHours += s.hours;
    if (s.kind === "PTO") r.ptoHours += s.hours;
  }
  for (const d of i.offDays) row(monthKey(d.date), d.name).timeOffDays += 1;
  return [...map.values()]
    .map(({ dates, ...r }) => ({ ...r, hours: r2(r.hours), daysWorked: dates.size, sickHours: r2(r.sickHours), ptoHours: r2(r.ptoHours) }))
    .sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name));
}
