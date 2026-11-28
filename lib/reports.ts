import { loadAutoPto } from "./autoPto";
import { prisma } from "./db";
import { jcStatus, type JcStatus } from "./jc";
import { getPayrollSettings } from "./settings";
import {
  computeEmployeePay,
  employerTaxes,
  paddedRange,
  type EmployeePay,
  type EmployerTaxes,
} from "./payroll";
import { addDays, rangeBoundsUtc, type DateRange } from "./time";

export type ReportRow = {
  userId: string;
  name: string;
  jobTitle: string;
  payType: string;
  payRateCents: number;
  pay: EmployeePay;
  taxes: EmployerTaxes;
  laborCents: number; // gross + employer taxes
  zip: string;
  jc: JcStatus; // resident | nonresident (taxed) | unknown (no zip on file)
};

export type Report = {
  range: DateRange;
  rows: ReportRow[];
  totals: { workedMin: number; otMin: number; sickHours: number; ptoHours: number; grossCents: number; taxCents: number; laborCents: number; jcCents: number; jcTaxedGrossCents: number; unknownZip: string[] };
};

export async function buildReport(range: DateRange, now = new Date()): Promise<Report> {
  const s = await getPayrollSettings();
  const yearStart = `${range.start.slice(0, 4)}-01-01`;
  // one query covers year-to-date (for wage-base caps) through the end of the padded range
  const [from] = rangeBoundsUtc(paddedRange({ start: yearStart, end: yearStart }).start, yearStart);
  const [, to] = rangeBoundsUtc(range.end, paddedRange(range).end);

  const [users, entries, sickLogs, autoPto] = await Promise.all([
    prisma.user.findMany({ orderBy: { name: "asc" } }),
    prisma.timeEntry.findMany({ where: { clockIn: { gte: from, lt: to } } }),
    prisma.sickLog.findMany({ where: { date: { gte: yearStart, lte: range.end } } }),
    loadAutoPto({ start: yearStart, end: range.end }, now), // blue PTO days pay 8 hours automatically
  ]);
  const sick = [...sickLogs, ...autoPto];

  const rows: ReportRow[] = [];
  for (const u of users) {
    const ue = entries.filter((e) => e.userId === u.id);
    const us = sick.filter((x) => x.userId === u.id);
    const pay = computeEmployeePay(u, ue, us, range, s, now);
    if (!u.active && pay.workedMin === 0 && pay.sickHours === 0 && pay.ptoHours === 0) continue;
    const ytdBefore =
      range.start > yearStart
        ? computeEmployeePay(u, ue, us, { start: yearStart, end: addDays(range.start, -1) }, s, now).grossCents
        : 0;
    const jc = jcStatus(u.addrZip, s.jcZips);
    const taxes = employerTaxes(pay.grossCents, ytdBefore, s, jc === "nonresident");
    rows.push({
      userId: u.id,
      name: u.name,
      jobTitle: u.jobTitle,
      payType: u.payType,
      payRateCents: u.payRateCents,
      pay,
      taxes,
      laborCents: pay.grossCents + taxes.total,
      zip: u.addrZip,
      jc,
    });
  }
  const sum = (f: (r: ReportRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  return {
    range,
    rows,
    totals: {
      workedMin: sum((r) => r.pay.workedMin),
      otMin: sum((r) => r.pay.otMin),
      sickHours: sum((r) => r.pay.sickHours),
      ptoHours: sum((r) => r.pay.ptoHours),
      grossCents: sum((r) => r.pay.grossCents),
      taxCents: sum((r) => r.taxes.total),
      laborCents: sum((r) => r.laborCents),
      jcCents: sum((r) => r.taxes.jcPayroll),
      jcTaxedGrossCents: sum((r) => (r.jc === "nonresident" ? r.pay.grossCents : 0)),
      unknownZip: rows.filter((r) => r.jc === "unknown" && r.pay.grossCents > 0).map((r) => r.name),
    },
  };
}
