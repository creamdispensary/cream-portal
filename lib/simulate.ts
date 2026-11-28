import { matchUser } from "./match";
import { addDays, nyLocalToUtc } from "./time";

export const SIM_NOTE = "Simulated clock-in";

export type SimShift = { id: string; date: string; userId: string | null; nameOnSheet: string; slot: string; startMin: number | null; endMin: number | null; label: string };
export type SimUser = { id: string; name: string; scheduleName: string | null };
export type SimMark = { userId: string; date: string; slot: string };
export type SimEntry = { userId: string; clockIn: Date; clockOut: Date };
export type SimPlan = { entries: SimEntry[]; skippedNames: string[] };

const NO_WORK = ["TIME_OFF", "PTO", "UNAVAILABLE"];

/** Turn scheduled shifts into clock-in/out rows at the exact scheduled times. Pure, so it can be tested. */
export function planSimulation(shifts: SimShift[], users: SimUser[], marks: SimMark[], weekStart: string): SimPlan {
  const weekEnd = addDays(weekStart, 6);
  const marked = new Set(marks.map((m) => `${m.userId}|${m.date}|${m.slot}|`).concat(marks.map((m) => `${m.userId}|${m.date}||`)));
  const entries: SimEntry[] = [];
  const skipped = new Set<string>();
  for (const s of shifts) {
    if (s.date < weekStart || s.date > weekEnd) continue;
    if (NO_WORK.includes(s.label) || s.startMin === null || s.endMin === null) continue;
    const userId = s.userId ?? matchUser(users, s.nameOnSheet)?.id ?? null;
    if (!userId) { skipped.add(s.nameOnSheet); continue; }
    if (marked.has(`${userId}|${s.date}|${s.slot}|`) || marked.has(`${userId}|${s.date}||`)) continue;
    const end = s.endMin <= s.startMin ? s.endMin + 1440 : s.endMin; // closes after midnight
    const base = nyLocalToUtc(s.date, Math.floor(s.startMin / 60), s.startMin % 60);
    entries.push({ userId, clockIn: base, clockOut: new Date(base.getTime() + (end - s.startMin) * 60000) });
  }
  entries.sort((a, b) => a.clockIn.getTime() - b.clockIn.getTime());
  return { entries, skippedNames: [...skipped].sort() };
}
