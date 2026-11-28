import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStatus } from "@/lib/monitor";

export const dynamic = "force-dynamic";

/**
 * For an outside uptime monitor (UptimeRobot, Better Stack...): GET /api/health?token=CRON_SECRET
 * 200 = database writes and reads work and the background checks are current; 503 = something is wrong.
 */
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.nextUrl.searchParams.get("token") !== process.env.CRON_SECRET) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const problems: string[] = [];
  try {
    const v = new Date().toISOString();
    await prisma.systemStatus.upsert({ where: { key: "health-probe" }, create: { key: "health-probe", value: v }, update: { value: v } });
    if ((await getStatus("health-probe")) !== v) problems.push("database read-back mismatch");
  } catch (e) {
    problems.push(`database: ${e instanceof Error ? e.message : e}`);
  }
  try {
    const ok = await getStatus("lastOkTick");
    if (!ok || Date.now() - new Date(ok).getTime() > 5 * 60_000) problems.push("background checks have not passed in the last 5 minutes");
  } catch {}
  return NextResponse.json({ ok: problems.length === 0, problems, at: new Date().toISOString() }, { status: problems.length ? 503 : 200 });
}
