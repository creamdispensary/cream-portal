import { NextResponse } from "next/server";
import { driveUpload } from "@/lib/drive";
import { cleanDriveName, MAX_UPLOAD_BYTES } from "@/lib/driveCore";
import { guard } from "@/lib/filesGuard";

export const dynamic = "force-dynamic";

/** Upload one file into a folder: POST /api/files/upload?parent=<folderId>&name=<file name>, raw file as the body. */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const g = await guard(req, url.searchParams.get("parent") ?? "");
  if ("res" in g) return g.res;
  if (!g.path[g.path.length - 1].isFolder) return new NextResponse("Not a folder", { status: 400 });
  const name = cleanDriveName(url.searchParams.get("name"));
  const length = Number(req.headers.get("content-length") ?? NaN);
  if (!name) return new NextResponse("Missing file name", { status: 400 });
  if (!Number.isFinite(length)) return new NextResponse("Missing file size", { status: 411 });
  if (length > MAX_UPLOAD_BYTES) return new NextResponse(`That file is over ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. Add large files in Google Drive directly.`, { status: 413 });
  try {
    const id = await driveUpload(url.searchParams.get("parent")!, name, req.headers.get("content-type") || "application/octet-stream", length, req.body);
    return NextResponse.json({ id });
  } catch (e) {
    return new NextResponse(`Upload failed: ${(e as Error).message}`.slice(0, 300), { status: 502 });
  }
}
