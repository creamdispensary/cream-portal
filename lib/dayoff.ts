import { addDays, daysBetween, mondayOf } from "./time";

export type SchedRow = { date: string; userId: string | null; nameOnSheet: string; label: string };
export const personKey = (userId: string | null, name: string) => userId ?? `n:${name}`;

/**
 * Regular days off: on a day that has a posted schedule, anyone who appears on that week's schedule
 * but has no shift that day (and isn't already covered by a time-off entry) is simply "off".
 * `covered` holds `${personKey}:${date}` keys for time off already shown.
 */
export function computeDayOffs(rows: SchedRow[], start: string, end: string, covered: Set<string>) {
  const posted = new Set(rows.map((r) => r.date));
  const people = new Map<string, Map<string, string>>(); // week -> personKey -> name
  const working = new Set<string>();
  for (const r of rows) {
    const wk = mondayOf(r.date);
    const pk = personKey(r.userId, r.nameOnSheet);
    if (!people.has(wk)) people.set(wk, new Map());
    people.get(wk)!.set(pk, r.nameOnSheet);
    if (r.label !== "TIME_OFF" && r.label !== "PTO" && r.label !== "UNAVAILABLE") working.add(`${pk}:${r.date}`);
  }
  const out: { key: string; name: string; date: string }[] = [];
  const n = daysBetween(start, end);
  for (let i = 0; i <= n; i++) {
    const date = addDays(start, i);
    if (!posted.has(date)) continue;
    for (const [pk, name] of people.get(mondayOf(date)) ?? []) {
      const k = `${pk}:${date}`;
      if (!working.has(k) && !covered.has(k)) out.push({ key: k, name, date });
    }
  }
  return out;
}
