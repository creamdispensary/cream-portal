import { NextResponse } from "next/server";
import { getCurrentUser, isAdmin, isManager } from "@/lib/auth";
import { canSeeDrivePath, driveConfigured } from "@/lib/driveCore";
import { drivePath, type DriveEntry } from "@/lib/drive";

/** Shared checks for the Files API: signed-in manager, same-site request, Drive connected, item visible to this user. */
export async function guard(req: Request, itemId: string): Promise<{ res: NextResponse } | { path: DriveEntry[] }> {
  const user = await getCurrentUser();
  if (!user || !isManager(user)) return { res: new NextResponse("Not allowed", { status: 403 }) };
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return { res: new NextResponse("Not allowed", { status: 403 }) };
  if (!driveConfigured()) return { res: new NextResponse("Google Drive is not connected", { status: 503 }) };
  const path = await drivePath(itemId);
  if (!path || !canSeeDrivePath(path.slice(1).map((p) => p.name), isAdmin(user))) return { res: new NextResponse("Not found", { status: 404 }) };
  return { path };
}
