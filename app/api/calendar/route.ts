import { NextRequest, NextResponse } from "next/server";
import { canEditEvents, getCurrentUser, isManager } from "@/lib/auth";
import { loadEventItems } from "@/lib/calEvents";
import { prisma } from "@/lib/db";
import { computeDayOffs, personKey } from "@/lib/dayoff";
import { describeShifts } from "@/lib/shifts";
import { addDays, daysBetween, isValidDate, mondayOf, minutesToLabel } from "@/lib/time";

export const dynamic = "force-dynamic";

import type { CalItem } from "@/lib/calEvents";
export type { CalItem };

const SLOT = { OPEN: "Open", SHIFT2: "Shift 2", CLOSE: "Close" } as const;
const SLOT_ORDER = ["OPEN", "SHIFT2", "CLOSE"];
const sameName = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x === y || x.split(" ")[0] === y || y.split(" ")[0] === x;
};
const key = (userId: string | null, name: string, date: string) => `${personKey(userId, name)}:${date}`;

export async function GET(req: NextRequest) {
  const start = req.nextUrl.searchParams.get("start") ?? "";
  const end = req.nextUrl.searchParams.get("end") ?? "";
  if (!isValidDate(start) || !isValidDate(end) || daysBetween(start, end) > 62 || end < start)
    return NextResponse.json({ error: "Bad range" }, { status: 400 });

  const user = await getCurrentUser();
  const mgr = user ? isManager(user) : false;
  const canEdit = user ? canEditEvents(user) : false;
  const items: CalItem[] = [];

  const staff = mgr ? await prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  const evs = await loadEventItems(start, end, canEdit, user ? { id: user.id, manager: mgr } : null);
  items.push(...evs.items);

  // Posted schedule (signed-in staff only)
  const shifts = user ? await prisma.scheduleShift.findMany({ where: { date: { gte: start, lte: end } }, orderBy: [{ date: "asc" }, { startMin: "asc" }] }) : [];
  const works = new Map<string, string[]>();
  for (const s of shifts) {
    if (s.startMin === null || s.endMin === null || s.label === "TIME_OFF" || s.label === "PTO" || s.label === "UNAVAILABLE") continue;
    const k = key(s.userId, s.nameOnSheet, s.date);
    works.set(k, [...(works.get(k) ?? []), `${SLOT[s.slot as keyof typeof SLOT]} ${minutesToLabel(s.startMin)}-${minutesToLabel(s.endMin % 1440)}`]);
  }
  const still = (k: string) => (works.get(k) ? `Still working: ${works.get(k)!.join(", ")}` : "");

  // time-off requests
  const days = await prisma.timeOffDay.findMany({
    where: { date: { gte: start, lte: end }, request: { status: { in: ["PENDING", "APPROVED"] } } },
    include: { request: { include: { user: true } } },
  });
  const covered = new Set<string>(); // days already showing a time-off entry for that person
  for (const d of days) {
    const r = d.request;
    const mine = user?.id === r.userId;
    const approved = r.status === "APPROVED";
    if (!approved && !mine && !mgr) continue; // pending: owner + managers only
    const k = key(r.userId, r.user.name, d.date);
    covered.add(k);
    items.push({
      id: `to:${d.id}`,
      date: d.date,
      kind: approved ? (d.usePto && r.user.ptoEnabled && (mgr || mine) ? "pto" : "approved") : "pending", // PTO is only shown as PTO to the employee and managers
      // everyone sees WHO is off and which shifts; only managers (and the requester) see notes/reason/PTO
      title: `${r.user.name} off - ${describeShifts(d.shift)}${approved ? (d.usePto && r.user.ptoEnabled && (mgr || mine) ? " (PTO applied)" : "") : " (pending)"}`,
      detail: [mgr || mine ? d.note : "", mgr && r.user.ptoEnabled ? (d.usePto ? "Using PTO" : "Not PTO") : "", mgr ? `Reason: ${r.reason}` : "", still(k)].filter(Boolean).join(" · ") || undefined,
    });
  }

  // Black cells on the schedule PDF = approved time off, one row per slot; merge into one entry per person per day.
  const offGroups = new Map<string, { name: string; date: string; slots: string[]; id: string; pto: boolean }>();
  for (const s of shifts) {
    if (s.label !== "TIME_OFF" && s.label !== "PTO") continue;
    const k = key(s.userId, s.nameOnSheet, s.date);
    if (covered.has(k)) continue; // a request already covers this day
    const g = offGroups.get(k) ?? { name: s.nameOnSheet, date: s.date, slots: [] as string[], id: s.id, pto: false };
    g.slots.push(s.slot);
    if (s.label === "PTO" && (mgr || (user && (s.userId === user.id || sameName(s.nameOnSheet, user.name))))) g.pto = true;
    offGroups.set(k, g);
  }
  for (const [k, g] of offGroups) {
    covered.add(k);
    const slots = SLOT_ORDER.filter((x) => g.slots.includes(x));
    const label = slots.length >= 3 ? "Full Day" : slots.map((x) => SLOT[x as keyof typeof SLOT]).join(" & ");
    items.push({ id: `sf:${g.id}`, date: g.date, kind: g.pto ? "pto" : "approved", title: `${g.name} off - ${label}${g.pto ? " (PTO applied)" : ""}`, detail: [mgr ? "From posted schedule" : "", still(k)].filter(Boolean).join(" · ") || undefined });
  }

  for (const s of shifts) {
    if (s.label === "UNAVAILABLE" || s.label === "TIME_OFF" || s.label === "PTO") continue;
    const times = s.startMin !== null && s.endMin !== null ? `${minutesToLabel(s.startMin)}-${minutesToLabel(s.endMin % 1440)}` : s.label;
    items.push({ id: `sh:${s.id}`, date: s.date, kind: "shift", title: `${s.nameOnSheet} ${times}`, detail: `${s.jobTitle} · ${SLOT[s.slot as keyof typeof SLOT]}` });
  }

  // Regular days off: on a posted day, anyone on that week's schedule with no shift (and no time off) is simply off.
  if (user) {
    const weekRows = await prisma.scheduleShift.findMany({
      where: { date: { gte: mondayOf(start), lte: addDays(mondayOf(end), 6) } },
      select: { date: true, userId: true, nameOnSheet: true, label: true },
    });
    for (const o of computeDayOffs(weekRows, start, end, covered))
      items.push({ id: `do:${o.key}`, date: o.date, kind: "dayoff", title: `${o.name} - Day off` });
  }

  if (mgr) {
    const sick = await prisma.sickLog.findMany({ where: { date: { gte: start, lte: end } }, include: { user: true } });
    const text: Record<string, string> = { SICK: "called out sick", PTO: "PTO applied", NO_SHOW: "no show", REQUESTED_OFF: "requested off" };
    for (const s of sick) {
      const h = s.kind === "SICK" || s.kind === "PTO" ? `${s.hours}h` : "";
      items.push({ id: `sk:${s.id}`, date: s.date, kind: s.kind === "PTO" ? "pto" : "sick", title: `${s.user.name} ${text[s.kind] ?? "called out sick"}`, detail: [h, s.slot ? s.slot.replace("SHIFT2", "Shift 2").replace(/^(OPEN|CLOSE)$/, (m) => m[0] + m.slice(1).toLowerCase()) : "", s.note].filter(Boolean).join(" · ") || undefined });
    }
  }

  // within a day: events, then time off/sick, then who's working, then regular days off
  const order = { event: 0, external: 0, approved: 1, pto: 1, pending: 1, sick: 1, shift: 2, dayoff: 3 } as const;
  items.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
  return NextResponse.json({ items, errors: evs.errors, role: user ? (mgr ? "manager" : "employee") : "public", canEdit, staff });
}
