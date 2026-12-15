import { NextResponse } from "next/server";
import { driveList } from "@/lib/drive";
import { canSeeDrivePath } from "@/lib/driveCore";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { guard } from "@/lib/filesGuard";

export const dynamic = "force-dynamic";

/** Folder picker for "Move to": GET /api/files/folders?parent=<id> -> the folders inside it, plus the path to it. */
export async function GET(req: Request) {
  const parent = new URL(req.url).searchParams.get("parent") ?? "";
  const g = await guard(req, parent);
  if ("res" in g) return g.res;
  const admin = isAdmin((await getCurrentUser())!);
  const here = g.path.slice(1).map((p) => p.name);
  const kids = (await driveList(parent).catch(() => [])).filter((e) => e.isFolder && canSeeDrivePath([...here, e.name], admin));
  return NextResponse.json({ path: g.path.map((p, i) => ({ id: p.id, name: i === 0 ? "My Drive" : p.name })), folders: kids.map((k) => ({ id: k.id, name: k.name })) });
}
