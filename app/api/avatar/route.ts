import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isJpeg, MAX_AVATAR_BYTES } from "@/lib/avatarList";

export const dynamic = "force-dynamic";

/** Saves the signed-in person's own uploaded picture (the browser has already cropped it square and shrunk it). */
export async function POST(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || !u.active) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a picture first." }, { status: 400 });
  if (file.size > MAX_AVATAR_BYTES) return NextResponse.json({ error: "That picture is too big. Try a smaller one." }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isJpeg(bytes)) return NextResponse.json({ error: "Use a JPG, PNG or WebP picture." }, { status: 400 });
  const data = Buffer.from(bytes);
  await prisma.userAvatar.upsert({ where: { userId: u.id }, create: { userId: u.id, data }, update: { data } });
  await prisma.avatarClaim.deleteMany({ where: { userId: u.id } }); // an uploaded picture frees the built-in one
  await prisma.user.update({ where: { id: u.id }, data: { avatarUpload: true, avatarPreset: null, avatarVer: { increment: 1 } } });
  return NextResponse.json({ ok: true });
}
