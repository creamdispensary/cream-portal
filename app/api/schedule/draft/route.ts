import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isManager } from "@/lib/auth";
import { applyCellBody } from "@/lib/cellApply";
import { describeBody, parseCellBody } from "@/lib/cellDraft";
import { prisma } from "@/lib/db";
import { guarded } from "@/lib/safeWrite";
import { isValidDate, mondayOf } from "@/lib/time";

export const dynamic = "force-dynamic";

async function who() {
  const me = await getCurrentUser();
  return me && isManager(me) ? me : null;
}

/** Staged (unsaved) edits for a week. */
export async function GET(req: NextRequest) {
  if (!(await who())) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const start = req.nextUrl.searchParams.get("start") ?? "";
  if (!isValidDate(start)) return NextResponse.json({ error: "Bad date" }, { status: 400 });
  const ops = await prisma.scheduleDraftOp.findMany({ where: { weekStart: mondayOf(start) }, orderBy: { createdAt: "asc" } });
  return NextResponse.json({ ops: ops.map((o) => ({ id: o.id, summary: o.summary })) });
}

/** Undo one staged edit. */
export async function DELETE(req: NextRequest) {
  if (!(await who())) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const id = req.nextUrl.searchParams.get("id") ?? "";
  await prisma.scheduleDraftOp.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
}

/** action "save": post every staged edit for the week to the main calendar. action "discard": throw them away. */
export async function POST(req: NextRequest) {
  const me = await who();
  if (!me) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b || !isValidDate(String(b.start))) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const weekStart = mondayOf(String(b.start));
  const ops = await prisma.scheduleDraftOp.findMany({ where: { weekStart }, orderBy: { createdAt: "asc" } });

  if (b.action === "discard") {
    await prisma.scheduleDraftOp.deleteMany({ where: { weekStart } });
    return NextResponse.json({ ok: true, message: `Discarded ${ops.length} unsaved change${ops.length === 1 ? "" : "s"}.` });
  }
  if (b.action !== "save") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  if (ops.length === 0) return NextResponse.json({ ok: true, message: "Nothing to save." });

  let saved = 0;
  for (const o of ops) {
    const p = parseCellBody(JSON.parse(o.body));
    if (!p.ok) { await prisma.scheduleDraftOp.delete({ where: { id: o.id } }); continue; }
    const res = await guarded({ event: "schedule-save", userId: me.id, data: { weekStart, summary: o.summary } }, async () => {
      const err = await applyCellBody(p.body, me.id);
      return { id: o.id, err };
    });
    if (!res.ok) return NextResponse.json({ error: `Saved ${saved} of ${ops.length}. Stopped at “${o.summary}”: ${res.error}. The owner was alerted; the remaining changes are still staged.`, saved }, { status: 500 });
    if (res.value.err) return NextResponse.json({ error: `Saved ${saved} of ${ops.length}. Couldn't post “${o.summary}”: ${res.value.err} Undo that change and try again.`, saved }, { status: 400 });
    await prisma.scheduleChange.create({ data: { weekStart, date: p.body.date, employee: p.body.name, summary: describeBody(p.body), savedBy: me.name } });
    await prisma.scheduleDraftOp.delete({ where: { id: o.id } });
    saved++;
  }
  revalidatePath("/manager/schedule");
  revalidatePath("/");
  return NextResponse.json({ ok: true, saved, message: `Saved ${saved} change${saved === 1 ? "" : "s"} to the main calendar.` });
}
