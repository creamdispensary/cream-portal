import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { createPickup, createSwap, mySwapShifts } from "@/lib/swaps";
import { isValidDate } from "@/lib/time";

export const dynamic = "force-dynamic";

/** My upcoming shifts that could be offered in a swap (for the dropdown). */
export async function GET(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const week = req.nextUrl.searchParams.get("week") ?? "";
  return NextResponse.json({ shifts: await mySwapShifts(me.id, new Date(), isValidDate(week) ? week : undefined) });
}

/** Ask to swap: theirSid = the shift I clicked, mySid = my shift I give in return. */
export async function POST(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const b = await req.json().catch(() => null);
  const theirSid = String(b?.theirSid ?? ""), mySid = String(b?.mySid ?? "");
  if (b?.pickup && theirSid) {
    const r = await createPickup({ id: me.id, name: me.name, email: me.email }, theirSid, String(b?.note ?? ""));
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    revalidatePath("/");
    return NextResponse.json({ message: r.message });
  }
  if (!theirSid || !mySid) return NextResponse.json({ error: "Pick one of your shifts to give in return." }, { status: 400 });
  const r = await createSwap({ id: me.id, name: me.name, email: me.email }, theirSid, mySid, String(b?.note ?? ""));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  revalidatePath("/");
  return NextResponse.json({ message: r.message });
}
