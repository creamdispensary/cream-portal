import { NextResponse } from "next/server";
import { driveMove, drivePath } from "@/lib/drive";
import { isProtected, canSeeDrivePath } from "@/lib/driveCore";
import { isAdmin } from "@/lib/auth";
import { getCurrentUser } from "@/lib/auth";
import { guard } from "@/lib/filesGuard";

export const dynamic = "force-dynamic";

/** Move an item into another folder. Body: { to: folderId }. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const g = await guard(req, params.id);
  if ("res" in g) return g.res;
  const item = g.path[g.path.length - 1];
  const from = g.path[g.path.length - 2];
  if (!from) return new NextResponse("The top of the Drive cannot be moved", { status: 400 });
  if (isProtected(item.name, item.id)) return new NextResponse("The portal depends on this one, so it can't be moved here.", { status: 409 });
  const to = String(((await req.json().catch(() => ({}))) as { to?: string }).to ?? "");
  const user = await getCurrentUser();
  const dest = await drivePath(to);
  if (!user || !dest || !dest[dest.length - 1].isFolder || !canSeeDrivePath(dest.slice(1).map((p) => p.name), isAdmin(user))) return new NextResponse("That folder could not be found.", { status: 404 });
  if (dest.some((p) => p.id === item.id)) return new NextResponse("A folder can't be moved into itself.", { status: 400 });
  if (to === from.id) return NextResponse.json({ ok: true });
  try {
    await driveMove(item.id, from.id, to);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return new NextResponse(`Could not move: ${(e as Error).message}`.slice(0, 300), { status: 502 });
  }
}
