import { NextRequest, NextResponse } from "next/server";
import { checkLongShifts } from "@/lib/alerts";
import { runShiftAlerts } from "@/lib/shiftAlerts";

export const dynamic = "force-dynamic";

// Call every 5-10 minutes from any scheduler (Vercel Cron, cron-job.org, Windows Task Scheduler):
//   curl -H "Authorization: Bearer $CRON_SECRET" https://your-site/api/cron/alerts
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ...(await checkLongShifts()), ...(await runShiftAlerts()) });
}
