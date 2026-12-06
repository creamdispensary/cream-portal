import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseSchedulePdf } from "@/lib/schedulePdf";
import { addDays } from "@/lib/time";
import { matchUser } from "@/lib/match";
import { putToDrive } from "@/lib/drive";
import { driveConfigured, SCHEDULES_FOLDER, scheduleFileName } from "@/lib/driveCore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The file is parsed again here rather than trusting what the browser sends back.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !isAdmin(user)) return NextResponse.json({ error: "Only the admin manager can upload schedules." }, { status: 403 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size > 5_000_000) return NextResponse.json({ error: "Attach the PDF again." }, { status: 400 });
  let override: Set<string>;
  try {
    override = new Set(JSON.parse(String(form.get("overrideDates") ?? "[]")) as string[]);
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const original = Buffer.from(await file.arrayBuffer());
  const weeks = (await parseSchedulePdf(new Uint8Array(original))).filter((w) => w.weekStart);
  if (weeks.length === 0) return NextResponse.json({ error: "No schedule found in that PDF." }, { status: 422 });

  const users = await prisma.user.findMany({ where: { active: true } });
  let posted = 0;
  const skipped: string[] = [];
  const replaced: string[] = [];

  for (const w of weeks) {
    const upload = await prisma.scheduleUpload.create({ data: { weekStart: w.weekStart, filename: file.name.slice(0, 200), uploadedById: user.id } });
    const colOf = (name: string) => Math.max(0, w.employees.findIndex((e) => e.name === name));
    for (let i = 0; i < 7; i++) {
      const date = addDays(w.weekStart, i);
      const existing = await prisma.scheduleShift.count({ where: { date } });
      if (existing > 0 && !override.has(date)) {
        skipped.push(date);
        continue;
      }
      const rows = [
        ...w.shifts
          .filter((s) => s.date === date)
          .map((s) => ({
            uploadId: upload.id, date, userId: matchUser(users, s.name)?.id ?? null, nameOnSheet: s.name, jobTitle: s.jobTitle,
            slot: s.slot, startMin: s.startMin, endMin: s.endMin, label: s.label, col: colOf(s.name),
          })),
        ...w.markers.filter((m) => m.date === date).flatMap((m) => {
          const base = { uploadId: upload.id, date, userId: matchUser(users, m.name)?.id ?? null, nameOnSheet: m.name, jobTitle: w.employees.find((e) => e.name === m.name)?.jobTitle ?? "", startMin: null, endMin: null, label: m.kind, col: colOf(m.name) };
          // approved time off keeps one row per slot so the calendar can say exactly which shifts are off;
          // unavailable (gray) is only informational, so one row is enough
          return (m.kind === "TIME_OFF" || m.kind === "PTO" ? m.slots : [m.slots[0]]).filter((s) => s !== undefined).map((slot) => ({ ...base, slot }));
        }),
      ];
      await prisma.$transaction([
        ...(existing > 0 ? [prisma.scheduleShift.deleteMany({ where: { date } })] : []),
        prisma.scheduleShift.createMany({ data: rows }),
      ]);
      if (existing > 0) replaced.push(date);
      posted++;
    }
  }
  await prisma.scheduleUpload.deleteMany({ where: { shifts: { none: {} } } });

  // keep an untouched copy of the PDF in Drive: <main folder> / Schedules / "Sept 14-20 (2026).pdf" (a re-upload of the same week replaces it)
  let drive = "";
  if (posted > 0) {
    const starts = weeks.map((w) => w.weekStart).sort();
    const name = scheduleFileName(starts[0], addDays(starts[starts.length - 1], 6));
    if (!driveConfigured()) drive = "Google Drive isn't connected yet, so no copy of the PDF was saved.";
    else {
      try { await putToDrive(SCHEDULES_FOLDER, name, original, "application/pdf"); drive = `A copy of the PDF was saved in Drive: ${SCHEDULES_FOLDER} / ${name}`; }
      catch (e) { drive = `The schedule was posted, but the copy could not be saved to Drive (${(e instanceof Error ? e.message : String(e)).slice(0, 100)}). Upload the PDF again later to save it.`; }
    }
  }
  return NextResponse.json({ postedDays: posted, replaced, skipped, drive });
}
