import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** An uploaded avatar. Only signed-in staff can fetch it; the ?v= in the link changes whenever the picture does. */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const u = await getCurrentUser();
  if (!u) return new NextResponse("Not signed in", { status: 401 });
  const a = await prisma.userAvatar.findUnique({ where: { userId: params.id } });
  if (!a) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(a.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });
}
