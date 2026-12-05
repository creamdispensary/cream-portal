import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isManager } from "@/lib/auth";
import { applyToRows, describeBody, parseCellBody, type ShiftRow } from "@/lib/cellDraft";
import { prisma } from "@/lib/db";
import { matchUser } from "@/lib/match";
import { addDays, mondayOf } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Stage one edit of the weekly editor. It only reaches the main calendar when a manager clicks Save (see /api/schedule/draft). */
export async function POST(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me || !isManager(me)) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const parsed = parseCellBody(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { body, op } = parsed;

  if (["pto", "sick", "noshow"].includes(body.op) && !body.userId && !matchUser(await prisma.user.findMany({ where: { active: true } }), body.name)) {
    return NextResponse.json({ error: `${body.name} isn't linked to an employee account, so ${body.op === "pto" ? "PTO" : body.op === "sick" ? "sick" : "no show"} hours can't be applied to payroll. Set "Name on the schedule PDF" on their profile.` }, { status: 400 });
  }

  // validate against what the week will look like with the staged edits already applied
  const weekStart = mondayOf(body.date);
  const [live, staged] = await Promise.all([
    prisma.scheduleShift.findMany({ where: { date: { gte: weekStart, lte: addDays(weekStart, 6) } } }),
    prisma.scheduleDraftOp.findMany({ where: { weekStart }, orderBy: { createdAt: "asc" } }),
  ]);
  let rows: ShiftRow[] = live.map((r) => ({ id: r.id, date: r.date, userId: r.userId, nameOnSheet: r.nameOnSheet, jobTitle: r.jobTitle, slot: r.slot, startMin: r.startMin, endMin: r.endMin, label: r.label, col: r.col }));
  try {
    for (const s of staged) { const p = parseCellBody(JSON.parse(s.body)); if (p.ok) rows = applyToRows(rows, p.body, p.op); }
    applyToRows(rows, body, op);
  } catch (e: any) {
    return NextResponse.json({ error: e.message ?? "Couldn't make that change." }, { status: 400 });
  }
  await prisma.scheduleDraftOp.create({ data: { weekStart, body: JSON.stringify(body), summary: `${body.name}, ${body.date}: ${describeBody(body)}`, createdById: me.id } });
  return NextResponse.json({ ok: true, message: "Change added. Click “Save schedule changes” to post it to the main calendar." });
}
