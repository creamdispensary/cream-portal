import { NextResponse } from "next/server";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { buildWorkbook } from "@/lib/excel";
import { todayNY } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Fresh Excel workbook of all important data. Admin only. */
export async function GET() {
  const u = await getCurrentUser();
  if (!u || !isAdmin(u)) return new NextResponse("Forbidden", { status: 403 });
  const buf = Buffer.from(await (await buildWorkbook()).xlsx.writeBuffer());
  return new NextResponse(buf, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="cream-data-${todayNY()}.xlsx"` } });
}
