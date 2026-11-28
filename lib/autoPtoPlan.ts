import { matchUser } from "./match";
import { toNYDate, type DateRange } from "./time";

export const AUTO_PTO_HOURS = 8;

export type PtoShift = { date: string; userId: string | null; nameOnSheet: string; label: string };
export type PtoUser = { id: string; name: string; scheduleName: string | null };
export type AutoPto = { userId: string; date: string; hours: number; kind: "PTO" };

/**
 * A blue (PTO) day on the posted schedule pays 8 hours once that day arrives,
 * unless the person clocked in that day or a sick/PTO/no-show mark was already applied to it.
 * Pure so it can be tested.
 */
export function planAutoPto(
  shifts: PtoShift[],
  users: PtoUser[],
  marked: { userId: string; date: string }[],
  worked: { userId: string; date: string }[],
  today: string,
  range: DateRange,
): AutoPto[] {
  const skip = new Set([...marked, ...worked].map((x) => `${x.userId}|${x.date}`));
  const out = new Map<string, AutoPto>();
  for (const s of shifts) {
    if (s.label !== "PTO") continue;
    if (s.date > today || s.date < range.start || s.date > range.end) continue; // only once the day has arrived
    const userId = s.userId ?? matchUser(users, s.nameOnSheet)?.id ?? null;
    if (!userId) continue;
    const key = `${userId}|${s.date}`;
    if (skip.has(key) || out.has(key)) continue; // one 8-hour day per person, even if several slots are blue
    out.set(key, { userId, date: s.date, hours: AUTO_PTO_HOURS, kind: "PTO" });
  }
  return [...out.values()];
}

