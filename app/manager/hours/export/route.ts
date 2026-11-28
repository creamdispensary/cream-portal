import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { buildReport } from "@/lib/reports";
import { isValidDate } from "@/lib/time";

export const dynamic = "force-dynamic";
const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || !isAdmin(u)) return new NextResponse("Forbidden", { status: 403 });
  const start = req.nextUrl.searchParams.get("start") ?? "";
  const end = req.nextUrl.searchParams.get("end") ?? "";
  if (!isValidDate(start) || !isValidDate(end) || end < start) return new NextResponse("Bad range", { status: 400 });
  const r = await buildReport({ start, end });
  const d = (c: number) => (c / 100).toFixed(2);
  const lines = [
    ["Employee", "Pay type", "Rate", "Hours worked", "Regular hrs", "OT hrs", "Sick hrs", "PTO hrs", "Gross pay", "Social Security", "Medicare", "FUTA", "NJ UI/WF", "NJ TDI", "Other employer cost", "Home zip", "Jersey City resident?", "JC payroll tax", "Employer taxes total", "Total labor"].map(q).join(","),
    ...r.rows.map((x) =>
      [x.name, x.payType, d(x.payRateCents), (x.pay.workedMin / 60).toFixed(2), (x.pay.regularMin / 60).toFixed(2), (x.pay.otMin / 60).toFixed(2), x.pay.sickHours.toFixed(2), x.pay.ptoHours.toFixed(2), d(x.pay.grossCents), d(x.taxes.socialSecurity), d(x.taxes.medicare), d(x.taxes.futa), d(x.taxes.njSui), d(x.taxes.njTdi), d(x.taxes.workersComp + x.taxes.other), x.zip, x.jc === "resident" ? "Yes" : x.jc === "nonresident" ? "No" : "Unknown", d(x.taxes.jcPayroll), d(x.taxes.total), d(x.laborCents)].map(q).join(","),
    ),
  ];
  return new NextResponse(lines.join("\r\n"), { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="cream-hours-${start}_to_${end}.csv"` } });
}
