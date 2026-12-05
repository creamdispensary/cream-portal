import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { buildWorkbook } from "@/lib/excel";
import { isValidDate, todayNY } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * Fresh Excel workbook of all important data. Admin only.
 * With ?start=YYYY-MM-DD&end=YYYY-MM-DD the first tab (Payroll Summary) is for that pay period or range.
 */
export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || !isAdmin(u)) return new NextResponse("Forbidden", { status: 403 });
  const start = req.nextUrl.searchParams.get("start") ?? "";
  const end = req.nextUrl.searchParams.get("end") ?? "";
  const range = isValidDate(start) && isValidDate(end) && start <= end ? { start, end } : undefined;
  const buf = Buffer.from(await (await buildWorkbook(new Date(), range)).xlsx.writeBuffer());
  const name = range ? `cream-payroll-${range.start}_to_${range.end}.xlsx` : `cream-data-${todayNY()}.xlsx`;
  return new NextResponse(buf, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"` } });
}
