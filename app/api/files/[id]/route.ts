import { NextResponse } from "next/server";
import { getCurrentUser, isAdmin, isManager } from "@/lib/auth";
import { driveConfigured, canSeeDrivePath, exportPlan, inlineSafe } from "@/lib/driveCore";
import { driveDownload, driveEntry, drivePath } from "@/lib/drive";

export const dynamic = "force-dynamic";

/** Streams one file from the CREAM Drive folder to a signed-in manager. ?dl=1 forces a download. */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user || !isManager(user)) return new NextResponse("Not allowed", { status: 403 });
  if (!driveConfigured()) return new NextResponse("Google Drive is not connected", { status: 503 });
  try {
    const entry = await driveEntry(params.id);
    const path = entry ? await drivePath(entry.id) : null;
    if (!entry || !path || !canSeeDrivePath(path.slice(1).map((p) => p.name), isAdmin(user))) return new NextResponse("Not found", { status: 404 });
    if (entry.isFolder) return NextResponse.redirect(new URL(`/files?f=${entry.id}`, req.url));
    const plan = exportPlan(entry.mimeType, entry.name);
    const upstream = await driveDownload(entry, plan.exportMime);
    const force = new URL(req.url).searchParams.get("dl") === "1";
    const inline = !force && inlineSafe(plan.mime);
    return new Response(upstream.body, {
      headers: {
        "Content-Type": plan.mime,
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(plan.filename)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return new NextResponse(`Could not read that file from Google Drive: ${(e as Error).message}`.slice(0, 300), { status: 502 });
  }
}
