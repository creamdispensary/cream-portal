import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseSchedulePdf } from "@/lib/schedulePdf";
import { addDays } from "@/lib/time";
import { matchUser } from "@/lib/match";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !isAdmin(user)) return NextResponse.json({ error: "Only the admin manager can upload schedules." }, { status: 403 });
  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Attach a PDF." }, { status: 400 });
  if (file.size > 5_000_000) return NextResponse.json({ error: "That file is too large (5 MB max)." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 4)) !== "%PDF") return NextResponse.json({ error: "That doesn't look like a PDF." }, { status: 400 });

  let weeks;
  try {
    weeks = await parseSchedulePdf(bytes);
  } catch {
    return NextResponse.json({ error: "Couldn't read that PDF. Export the schedule from the spreadsheet again (don't scan or photograph it)." }, { status: 422 });
  }
  const users = await prisma.user.findMany({ where: { active: true } });
  const out = [];
  for (const w of weeks) {
    if (!w.weekStart) {
      out.push({ schedule: w, conflicts: [], matches: [] });
      continue;
    }
    const existing = await prisma.scheduleShift.groupBy({
      by: ["date"],
      where: { date: { gte: w.weekStart, lte: addDays(w.weekStart, 6) } },
      _count: { _all: true },
    });
    out.push({
      schedule: w,
      conflicts: existing.map((e) => ({ date: e.date, count: e._count._all })),
      matches: w.employees.map((e) => ({ ...e, userId: matchUser(users, e.name)?.id ?? null, userName: matchUser(users, e.name)?.name ?? null })),
    });
  }
  return NextResponse.json({ weeks: out });
}

