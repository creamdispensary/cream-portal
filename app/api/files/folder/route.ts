import { NextResponse } from "next/server";
import { driveCreateFolder } from "@/lib/drive";
import { cleanDriveName } from "@/lib/driveCore";
import { guard } from "@/lib/filesGuard";

export const dynamic = "force-dynamic";

/** Create a folder. Body: { parent, name } -> { id }. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { parent?: string; name?: unknown };
  const g = await guard(req, String(body.parent ?? ""));
  if ("res" in g) return g.res;
  if (!g.path[g.path.length - 1].isFolder) return new NextResponse("Not a folder", { status: 400 });
  const name = cleanDriveName(body.name);
  if (!name) return new NextResponse("Type a folder name.", { status: 400 });
  try {
    return NextResponse.json({ id: await driveCreateFolder(body.parent!, name) });
  } catch (e) {
    return new NextResponse(`Could not create the folder: ${(e as Error).message}`.slice(0, 300), { status: 502 });
  }
}
