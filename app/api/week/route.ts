import { NextRequest, NextResponse } from "next/server";
import { canEditEvents, getCurrentUser, isManager } from "@/lib/auth";
import { loadEventItems } from "@/lib/calEvents";
import { prisma } from "@/lib/db";
import { addDays, isValidDate, mondayOf } from "@/lib/time";
import { buildWeek } from "@/lib/week";
import { applyMarks, applyToRows, parseCellBody, type ShiftRow } from "@/lib/cellDraft";
import type { SickIn } from "@/lib/week";

export const dynamic = "force-dynamic";

/** One week (Mon-Sun) for the dashboard board. Events are public; the schedule and time off need a sign-in. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("start") ?? "";
  if (!isValidDate(q)) return NextResponse.json({ error: "Bad date" }, { status: 400 });
  const weekStart = mondayOf(q);
  const weekEnd = addDays(weekStart, 6);

  const user = await getCurrentUser();
  const mgr = user ? isManager(user) : false;
  const canEdit = user ? canEditEvents(user) : false;

  const staff = mgr ? await prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  const evs = await loadEventItems(weekStart, weekEnd, canEdit, user ? { id: user.id, manager: mgr } : null);
  const events = evs.items.sort((a, b) => a.date.localeCompare(b.date));

  let draftCount = 0;
  let board = buildWeek({ weekStart, rows: [], timeOff: [], sick: [] });
  if (user) {
    const [rows, days, sick] = await Promise.all([
      prisma.scheduleShift.findMany({ where: { date: { gte: weekStart, lte: weekEnd } } }),
      prisma.timeOffDay.findMany({
        where: { date: { gte: weekStart, lte: weekEnd }, request: { status: { in: ["PENDING", "APPROVED"] } } },
        include: { request: { include: { user: true } } },
      }),
      prisma.sickLog.findMany({ where: { date: { gte: weekStart, lte: weekEnd } }, include: { user: true } }),
    ]);
    // the editor shows the week with its staged (unsaved) edits applied; everyone else sees only what is saved
    let shown: ShiftRow[] = rows.map((r) => ({ id: r.id, date: r.date, userId: r.userId, nameOnSheet: r.nameOnSheet, jobTitle: r.jobTitle, slot: r.slot, startMin: r.startMin, endMin: r.endMin, label: r.label, col: r.col }));
    // marks as they will be once staged edits are saved (sick / no show are staged like everything else)
    let marks: SickIn[] = sick.map((s) => ({ id: s.id, date: s.date, userId: s.userId, name: s.user.name, kind: s.kind, slot: s.slot, hours: s.hours }));
    if (mgr && req.nextUrl.searchParams.get("draft") === "1") {
      const staged = await prisma.scheduleDraftOp.findMany({ where: { weekStart }, orderBy: { createdAt: "asc" } });
      draftCount = staged.length;
      for (const s of staged) {
        const p = parseCellBody(JSON.parse(s.body));
        if (p.ok) { try { const before = shown; shown = applyToRows(shown, p.body, p.op); marks = applyMarks(marks, before, p.body, p.op); } catch { /* stale edit, ignored in the preview */ } }
      }
    }
    board = buildWeek({
      weekStart,
      rows: shown,
      timeOff: days
        .filter((d) => d.request.status === "APPROVED" || mgr || d.request.userId === user.id) // pending: owner + managers only
        .map((d) => ({
          date: d.date,
          shift: d.shift,
          status: d.request.status as "PENDING" | "APPROVED",
          userId: d.request.userId,
          name: d.request.user.name,
          reason: mgr ? d.request.reason : undefined, // reasons and notes are for managers only
          note: mgr ? d.note : undefined,
          usePto: d.usePto && d.request.user.ptoEnabled,
        })),
      viewer: { userId: user.id, name: user.name, manager: mgr },
      sick: marks
        // managers see every mark; everyone else only sees PTO (as Off, unless it's theirs) and requested off
        .filter((s) => mgr || s.kind === "PTO" || s.kind === "REQUESTED_OFF"),
    });
  }

  return NextResponse.json({
    weekStart,
    weekEnd,
    people: board.people,
    days: board.days,
    events,
    errors: evs.errors,
    role: user ? (mgr ? "manager" : "employee") : "public",
    canEdit,
    staff,
    draftCount,
    viewerId: user?.id,
  });
}
