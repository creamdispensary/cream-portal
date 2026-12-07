import { NextRequest, NextResponse } from "next/server";
import { canEditEvents, getCurrentUser, isManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canSeeEvent, parseEventInput } from "@/lib/events";

/** An event limited to certain people can only be touched by managers and those people. */
async function hidden(id: string, u: { id: string; role: string }) {
  const e = await prisma.calendarEvent.findUnique({ where: { id }, select: { visibleTo: true } });
  return Boolean(e) && !canSeeEvent(e!.visibleTo, { id: u.id, manager: u.role === "MANAGER" || u.role === "ADMIN" });
}

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const u = await getCurrentUser();
  if (!u || !canEditEvents(u)) return NextResponse.json({ error: "You don't have permission to edit events." }, { status: 403 });
  const p = parseEventInput(await req.json().catch(() => null));
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
  if (await hidden(params.id, u)) return NextResponse.json({ error: "That event no longer exists." }, { status: 404 });
  const { visibleTo, ...rest } = p.data; // only managers can change who an event is limited to
  try {
    await prisma.calendarEvent.update({ where: { id: params.id }, data: { ...rest, ...(isManager(u) && visibleTo !== undefined ? { visibleTo } : {}) } });
  } catch {
    return NextResponse.json({ error: "That event no longer exists." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const u = await getCurrentUser();
  if (!u || !canEditEvents(u)) return NextResponse.json({ error: "You don't have permission to delete events." }, { status: 403 });
  if (await hidden(params.id, u)) return NextResponse.json({ error: "That event no longer exists." }, { status: 404 });
  await prisma.calendarEvent.deleteMany({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
