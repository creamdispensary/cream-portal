import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { noteFileFor } from "@/lib/notesToFile";

export const dynamic = "force-dynamic";

/** Open a Note To File as a PDF (managers only). */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const me = await getCurrentUser();
  if (!me || !isManager(me)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const n = await prisma.noteToFile.findUnique({ where: { id: params.id } });
  if (!n) return NextResponse.json({ error: "No such note" }, { status: 404 });
  const { pdf, file } = noteFileFor(n);
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${file}"` } });
}
