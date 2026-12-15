import { NextResponse } from "next/server";
import { getCurrentUser, isAdmin, isManager } from "@/lib/auth";
import { driveConfigured, canSeeDrivePath, exportPlan, inlineSafe } from "@/lib/driveCore";
import { driveDownload, driveEntry, drivePath, driveRename, driveTrash } from "@/lib/drive";
import { cleanDriveName, isPortalName, isProtected } from "@/lib/driveCore";
import { guard } from "@/lib/filesGuard";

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

/** Rename a file or folder. Body: { name }. */
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const g = await guard(req, params.id);
  if ("res" in g) return g.res;
  const item = g.path[g.path.length - 1];
  if (g.path.length < 2) return new NextResponse("The top of the Drive cannot be renamed", { status: 400 });
  const name = cleanDriveName(((await req.json().catch(() => ({}))) as { name?: unknown }).name);
  if (!name) return new NextResponse("Type a name (up to 200 characters).", { status: 400 });
  if (isPortalName(item.name) || process.env.DRIVE_FOLDER_ID === item.id) return new NextResponse("The portal looks this up by name, so it can't be renamed here.", { status: 409 });
  try {
    await driveRename(item.id, name);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return new NextResponse(`Could not rename: ${(e as Error).message}`.slice(0, 300), { status: 502 });
  }
}

/** Delete = move to Google Drive's trash (it can be restored there for 30 days). */
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const g = await guard(req, params.id);
  if ("res" in g) return g.res;
  const item = g.path[g.path.length - 1];
  if (g.path.length < 2) return new NextResponse("The top of the Drive cannot be deleted", { status: 400 });
  if (isProtected(item.name, item.id)) return new NextResponse("The portal depends on this one, so it can't be deleted here.", { status: 409 });
  try {
    await driveTrash(item.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return new NextResponse(`Could not delete: ${(e as Error).message}`.slice(0, 300), { status: 502 });
  }
}
