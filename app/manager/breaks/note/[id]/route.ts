import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isManager } from "@/lib/auth";
import { noteForBreakCheck } from "@/lib/shiftAlerts";

export const dynamic = "force-dynamic";

/** Download the Note To File as a PDF (managers only; only for answers of "not approved"). */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const me = await getCurrentUser();
  if (!me || !isManager(me)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const n = await noteForBreakCheck(params.id);
  if (!n || n.bc.status !== "DENIED") return NextResponse.json({ error: "No note for that alert" }, { status: 404 });
  return new NextResponse(new Uint8Array(n.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${n.file}"` },
  });
}
