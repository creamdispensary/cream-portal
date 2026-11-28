import { prisma } from "./db";
import { planAutoPto, type AutoPto } from "./autoPtoPlan";
import { toNYDate, type DateRange } from "./time";

export { AUTO_PTO_HOURS } from "./autoPtoPlan";
export type { AutoPto };

/** Loads what planAutoPto needs for a date range. */
export async function loadAutoPto(range: DateRange, now = new Date()): Promise<AutoPto[]> {
  const today = toNYDate(now);
  const end = range.end < today ? range.end : today;
  if (end < range.start) return [];
  const [shifts, users, marks, entries] = await Promise.all([
    prisma.scheduleShift.findMany({ where: { label: "PTO", date: { gte: range.start, lte: end } } }),
    prisma.user.findMany({ where: { active: true } }),
    prisma.sickLog.findMany({ where: { date: { gte: range.start, lte: end } } }),
    prisma.timeEntry.findMany({ where: { clockIn: { gte: new Date(Date.parse(range.start + "T00:00:00Z") - 86400000), lt: new Date(Date.parse(end + "T00:00:00Z") + 2 * 86400000) } } }),
  ]);
  return planAutoPto(
    shifts,
    users,
    marks.map((m: { userId: string; date: string }) => ({ userId: m.userId, date: m.date })),
    entries.map((e: { userId: string; clockIn: Date }) => ({ userId: e.userId, date: toNYDate(e.clockIn) })),
    today,
    { start: range.start, end },
  );
}
