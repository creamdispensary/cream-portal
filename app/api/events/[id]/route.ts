import { NextRequest, NextResponse } from "next/server";
import { canEditEvents, getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseEventInput } from "@/lib/events";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const u = await getCurrentUser();
  if (!u || !canEditEvents(u)) return NextResponse.json({ error: "You don't have permission to edit events." }, { status: 403 });
  const p = parseEventInput(await req.json().catch(() => null));
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
  try {
    await prisma.calendarEvent.update({ where: { id: params.id }, data: p.data });
  } catch {
    return NextResponse.json({ error: "That event no longer exists." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const u = await getCurrentUser();
  if (!u || !canEditEvents(u)) return NextResponse.json({ error: "You don't have permission to delete events." }, { status: 403 });
  await prisma.calendarEvent.deleteMany({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
