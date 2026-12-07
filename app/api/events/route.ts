import { NextRequest, NextResponse } from "next/server";
import { canEditEvents, getCurrentUser, isManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseEventInput } from "@/lib/events";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || !canEditEvents(u)) return NextResponse.json({ error: "You don't have permission to add events." }, { status: 403 });
  const p = parseEventInput(await req.json().catch(() => null));
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
  const { visibleTo, ...rest } = p.data; // only managers can limit an event to certain employees
  const ev = await prisma.calendarEvent.create({ data: { ...rest, ...(isManager(u) && visibleTo ? { visibleTo } : {}), createdById: u.id } });
  return NextResponse.json({ id: ev.id });
}
