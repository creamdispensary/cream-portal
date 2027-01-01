import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { putEmployeeNote } from "@/lib/drive";
import { driveConfigured } from "@/lib/driveCore";
import { noteFileFor } from "@/lib/notesToFile";

export const dynamic = "force-dynamic";
const MAX = 15 * 1024 * 1024;
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Attach the scanned / photographed signed copy to a warning: it is saved next to the warning in the employee's Note To Files folder. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const me = await getCurrentUser();
  if (!me || !isManager(me)) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  if (!driveConfigured()) return NextResponse.json({ error: "Google Drive is not connected yet." }, { status: 400 });
  const n = await prisma.noteToFile.findUnique({ where: { id: params.id } });
  if (!n) return NextResponse.json({ error: "That warning no longer exists." }, { status: 404 });
  const form = await req.formData().catch(() => null);
  const f = form?.get("file");
  if (!f || typeof f === "string") return NextResponse.json({ error: "Choose the signed scan or photo first." }, { status: 400 });
  const ext = TYPES[f.type];
  if (!ext) return NextResponse.json({ error: "Use a PDF, JPG, PNG or WEBP file." }, { status: 400 });
  if (f.size > MAX) return NextResponse.json({ error: "That file is over 15 MB. Scan at a lower resolution." }, { status: 400 });
  try {
    const base = noteFileFor(n).file.replace(/\.pdf$/, "");
    const name = `SIGNED - ${base}.${ext}`;
    const folder = await putEmployeeNote(n.employeeName, name, Buffer.from(await f.arrayBuffer()), f.type);
    await prisma.noteToFile.update({ where: { id: n.id }, data: { signedFile: `${folder}/${name}`, signedAt: new Date() } });
    return NextResponse.json({ ok: true, message: "Signed copy saved in Drive." });
  } catch (e) {
    return NextResponse.json({ error: `Could not save to Drive (${(e instanceof Error ? e.message : String(e)).slice(0, 120)}).` }, { status: 502 });
  }
}
