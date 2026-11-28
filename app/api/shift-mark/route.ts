import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isManager } from "@/lib/auth";
import { shiftHours } from "@/lib/cellops";
import { prisma } from "@/lib/db";
import { matchUser } from "@/lib/match";

export const dynamic = "force-dynamic";
const KINDS = ["SICK", "PTO", "NO_SHOW", "REQUESTED_OFF"] as const;
const LABEL: Record<string, string> = { SICK: "sick time", PTO: "PTO", NO_SHOW: "a no show", REQUESTED_OFF: "requested off" };

/** Apply sick time / PTO / no show / requested off to one scheduled shift. Sick and PTO are paid for that shift's hours. */
export async function POST(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me || !isManager(me)) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const b = await req.json().catch(() => null);
  const kind = String(b?.kind ?? "");
  if (!b || !(KINDS as readonly string[]).includes(kind)) return NextResponse.json({ error: "Pick an option." }, { status: 400 });

  const shift = await prisma.scheduleShift.findUnique({ where: { id: String(b.sid ?? "") } });
  if (!shift || ["TIME_OFF", "PTO", "UNAVAILABLE"].includes(shift.label)) return NextResponse.json({ error: "Pick a scheduled shift." }, { status: 400 });
  const hours = shiftHours(shift.startMin, shift.endMin);
  if ((kind === "SICK" || kind === "PTO") && hours === null) return NextResponse.json({ error: "That shift has no times, so the hours can't be calculated." }, { status: 400 });

  let userId = shift.userId;
  if (!userId) {
    const users = await prisma.user.findMany({ where: { active: true } });
    userId = matchUser(users, shift.nameOnSheet)?.id ?? null;
  }
  if (!userId) return NextResponse.json({ error: `${shift.nameOnSheet} isn't linked to an employee account yet. Set "Name on the schedule PDF" on their profile.` }, { status: 400 });

  const paid = kind === "SICK" || kind === "PTO";
  await prisma.$transaction([
    prisma.sickLog.deleteMany({ where: { userId, date: shift.date, slot: shift.slot } }), // one mark per shift
    prisma.sickLog.create({ data: { userId, date: shift.date, slot: shift.slot, kind, hours: paid ? hours! : 0, note: "", markedById: me.id } }),
  ]);
  return NextResponse.json({ ok: true, message: `${shift.nameOnSheet}: ${paid ? `${hours} hours of ` : ""}${LABEL[kind]} applied.` });
}

/** Remove a mark again. Removes every mark covering that cell (this shift's own mark and any whole-day mark), so nothing is left behind. */
export async function DELETE(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me || !isManager(me)) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const slot = req.nextUrl.searchParams.get("slot") ?? "";
  const mark = await prisma.sickLog.findUnique({ where: { id } });
  if (!mark) return NextResponse.json({ ok: true });
  const slots = slot ? [slot, ""] : [mark.slot];
  await prisma.sickLog.deleteMany({ where: { OR: [{ id }, { userId: mark.userId, date: mark.date, slot: { in: slots } }] } });
  return NextResponse.json({ ok: true });
}
