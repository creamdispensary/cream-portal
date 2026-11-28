import ExcelJS from "exceljs";
import { mkdir, readdir, rename, unlink } from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { excelFileName, payPeriodsBetween, pruneExcel } from "./excelPlan";
import { jcStatus } from "./jc";
import { entryMinutes } from "./payroll";
import { buildReport } from "./reports";
import { getPayrollSettings } from "./settings";
import { fmtDateTime, minutesToLabel, toNYDate, todayNY } from "./time";
import { DATA_DIR } from "./paths";

export const EXPORT_DIR = process.env.EXPORT_DIR || path.join(DATA_DIR, "exports");

const NAVY = "FF181007";
function sheet(wb: ExcelJS.Workbook, name: string, cols: { h: string; w: number; fmt?: string }[], rows: (string | number | boolean | null)[][]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.h, width: c.w, style: c.fmt ? { numFmt: c.fmt } : {} }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  rows.forEach((r) => ws.addRow(r));
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}
const MONEY = '"$"#,##0.00';
const t = (d: Date | null) => (d ? d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) : "");
const cents = (c: number) => Math.round(c) / 100;
const slotName = (s: string) => ({ OPEN: "Open", SHIFT2: "Shift 2", CLOSE: "Close" } as Record<string, string>)[s] ?? s;

/** Builds the whole workbook from the database: every record, plus Hours & Labor for each pay period. */
export async function buildWorkbook(now = new Date()): Promise<ExcelJS.Workbook> {
  const [users, entries, requests, sick, shifts, uploads, changes, settings] = await Promise.all([
    prisma.user.findMany({ orderBy: { name: "asc" } }),
    prisma.timeEntry.findMany({ orderBy: { clockIn: "asc" }, include: { user: true } }),
    prisma.timeOffRequest.findMany({ orderBy: { submittedAt: "asc" }, include: { user: true, days: { orderBy: { date: "asc" } } } }),
    prisma.sickLog.findMany({ orderBy: [{ date: "asc" }], include: { user: true } }),
    prisma.scheduleShift.findMany({ orderBy: [{ date: "asc" }, { col: "asc" }, { startMin: "asc" }] }),
    prisma.scheduleUpload.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.scheduleChange.findMany({ orderBy: { createdAt: "asc" } }),
    getPayrollSettings(),
  ]);
  const wb = new ExcelJS.Workbook();
  wb.creator = "CREAM staff portal";
  wb.created = now;

  // README
  const info = wb.addWorksheet("About");
  info.getColumn(1).width = 110;
  [
    "CREAM staff portal data export",
    `Created ${fmtDateTime(now)} (New York time). This file is rebuilt automatically; it is a copy, the website is the master record.`,
    "Sheets: Clock-ins, Time Off, PTO & Sick, Schedule, Schedule Changes, Hours & Labor (one block per pay period), Employees.",
    "Schedule Changes lists only edits that were saved to the main calendar.",
    "Hours & Labor figures are estimates (see Payroll Settings in the portal). Jersey City payroll tax = 1% of gross for employees whose home zip is not a Jersey City zip.",
  ].forEach((l, i) => { const r = info.addRow([l]); if (i === 0) r.font = { bold: true, size: 14 }; });

  sheet(wb, "Clock-ins", [
    { h: "Employee", w: 22 }, { h: "Date", w: 12 }, { h: "Clock in", w: 11 }, { h: "Clock out", w: 11 }, { h: "Hours", w: 9, fmt: "0.00" }, { h: "Still clocked in?", w: 15 }, { h: "Edited by manager?", w: 17 }, { h: "Note", w: 40 },
  ], entries.map((e) => [e.user.name, toNYDate(e.clockIn), t(e.clockIn), t(e.clockOut), Math.round((entryMinutes(e, now) / 60) * 100) / 100, e.clockOut ? "" : "Yes", e.editedAt ? "Yes" : "", e.note]));

  sheet(wb, "Time Off", [
    { h: "Employee", w: 22 }, { h: "Status", w: 12 }, { h: "Submitted", w: 18 }, { h: "Day(s) off", w: 36 }, { h: "Shifts", w: 18 }, { h: "Uses PTO?", w: 11 }, { h: "Reason", w: 40 }, { h: "Decided by", w: 18 }, { h: "Decided at", w: 18 }, { h: "Manager comments", w: 36 }, { h: "Cancellation", w: 16 },
  ], requests.map((r) => [
    r.user.name, r.status, fmtDateTime(r.submittedAt), r.days.map((d) => d.date).join(", "),
    r.days.map((d) => (d.shift === "FULL" ? "Full day" : d.shift)).join(" | "), r.days.some((d) => d.usePto) ? "Yes" : "", r.reason,
    r.decidedByName ?? "", r.decidedAt ? fmtDateTime(r.decidedAt) : "", r.managerComments, r.cancelStatus === "PENDING" ? "Requested" : r.cancelStatus === "DENIED" ? "Denied" : r.status === "CANCELLED" ? "Cancelled" : "",
  ]));

  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  sheet(wb, "PTO & Sick", [
    { h: "Employee", w: 22 }, { h: "Date", w: 12 }, { h: "Type", w: 16 }, { h: "Hours", w: 9, fmt: "0.00" }, { h: "Shift", w: 10 }, { h: "Note", w: 40 }, { h: "Marked by", w: 20 }, { h: "Recorded", w: 18 },
  ], sick.map((s) => [s.user.name, s.date, ({ SICK: "Sick", PTO: "PTO", NO_SHOW: "No show", REQUESTED_OFF: "Requested off" } as Record<string, string>)[s.kind] ?? s.kind, s.hours, s.slot ? slotName(s.slot) : "Whole day", s.note, nameOf.get(s.markedById) ?? "", fmtDateTime(s.createdAt)]));

  sheet(wb, "Schedule", [
    { h: "Date", w: 12 }, { h: "Employee", w: 22 }, { h: "Job title", w: 14 }, { h: "Shift", w: 10 }, { h: "Start", w: 10 }, { h: "End", w: 10 }, { h: "Hours", w: 8, fmt: "0.00" }, { h: "Status / note", w: 34 },
  ], shifts.map((s) => {
    const timed = s.startMin !== null && s.endMin !== null;
    const status = s.label === "TIME_OFF" ? "Time off" : s.label === "PTO" ? "PTO" : s.label === "UNAVAILABLE" ? "Day off" : s.label;
    return [s.date, s.nameOnSheet, s.jobTitle, slotName(s.slot), timed ? minutesToLabel(s.startMin!) : "", timed ? minutesToLabel(s.endMin! % 1440) : "", timed ? Math.round(((s.endMin! - s.startMin!) / 60) * 100) / 100 : null, timed ? "" : status];
  }));

  sheet(wb, "Schedule Changes", [
    { h: "Saved at", w: 18 }, { h: "Week of", w: 12 }, { h: "Date changed", w: 13 }, { h: "Employee", w: 22 }, { h: "Change", w: 44 }, { h: "Saved by", w: 20 },
  ], [
    ...uploads.map((u) => [fmtDateTime(u.createdAt), u.weekStart, "", "", u.filename === "Manual edit" ? "Week created by manual edit" : `Schedule uploaded: ${u.filename}`, nameOf.get(u.uploadedById) ?? ""]),
    ...changes.map((c) => [fmtDateTime(c.createdAt), c.weekStart, c.date, c.employee, c.summary, c.savedBy]),
  ]);

  // Hours & Labor: one row per employee per pay period
  const periods = payPeriodsBetween(entries[0] ? toNYDate(entries[0].clockIn) : todayNY(now), todayNY(now));
  const hl: (string | number | null)[][] = [];
  for (const p of periods) {
    const r = await buildReport(p, now);
    for (const x of r.rows) {
      hl.push([`${p.start} to ${p.end}`, x.name, x.jobTitle, x.payType === "SALARY" ? "Salary" : "Hourly", cents(x.payRateCents), Math.round((x.pay.workedMin / 60) * 100) / 100, Math.round((x.pay.otMin / 60) * 100) / 100, x.pay.sickHours, x.pay.ptoHours, cents(x.pay.grossCents), cents(x.taxes.socialSecurity), cents(x.taxes.medicare), cents(x.taxes.futa), cents(x.taxes.njSui), cents(x.taxes.njTdi), cents(x.taxes.workersComp + x.taxes.other), x.zip, x.jc === "resident" ? "Yes" : x.jc === "nonresident" ? "No" : "Unknown", cents(x.taxes.jcPayroll), cents(x.taxes.total), cents(x.laborCents)]);
    }
    hl.push([`${p.start} to ${p.end}`, "TOTAL", "", "", null, Math.round((r.totals.workedMin / 60) * 100) / 100, Math.round((r.totals.otMin / 60) * 100) / 100, r.totals.sickHours, r.totals.ptoHours, cents(r.totals.grossCents), null, null, null, null, null, null, "", "", cents(r.totals.jcCents), cents(r.totals.taxCents), cents(r.totals.laborCents)]);
  }
  const ws = sheet(wb, "Hours & Labor", [
    { h: "Pay period", w: 24 }, { h: "Employee", w: 22 }, { h: "Job title", w: 14 }, { h: "Pay type", w: 9 }, { h: "Rate ($/hr or $/yr)", w: 14, fmt: MONEY }, { h: "Hours worked", w: 11, fmt: "0.00" }, { h: "OT hours", w: 9, fmt: "0.00" }, { h: "Sick hours", w: 10, fmt: "0.00" }, { h: "PTO hours", w: 10, fmt: "0.00" }, { h: "Gross pay", w: 12, fmt: MONEY },
    { h: "Social Security", w: 12, fmt: MONEY }, { h: "Medicare", w: 11, fmt: MONEY }, { h: "FUTA", w: 10, fmt: MONEY }, { h: "NJ UI/WF", w: 11, fmt: MONEY }, { h: "NJ TDI", w: 10, fmt: MONEY }, { h: "Other employer", w: 13, fmt: MONEY },
    { h: "Home zip", w: 10 }, { h: "Jersey City resident?", w: 14 }, { h: "Jersey City payroll tax", w: 15, fmt: MONEY }, { h: "Employer taxes total", w: 14, fmt: MONEY }, { h: "Total labor", w: 13, fmt: MONEY },
  ], hl);
  ws.eachRow((row) => { if (row.getCell(2).value === "TOTAL") row.font = { bold: true }; });

  sheet(wb, "Employees", [
    { h: "Name", w: 22 }, { h: "Email", w: 28 }, { h: "Phone", w: 16 }, { h: "Job title", w: 14 }, { h: "Access", w: 12 }, { h: "Status", w: 11 }, { h: "Active", w: 8 }, { h: "Address", w: 36 }, { h: "City", w: 16 }, { h: "State", w: 7 }, { h: "Zip", w: 9 }, { h: "Jersey City payroll tax applies?", w: 22 },
  ], users.map((u) => [u.name, u.email, u.phone, u.jobTitle, u.role === "ADMIN" ? "Admin" : u.role === "MANAGER" ? "Manager" : "Employee", u.employmentType === "PART_TIME" ? "Part time" : "Full time", u.active ? "Yes" : "No", [u.addrLine1, u.addrLine2].filter(Boolean).join(", "), u.addrCity, u.addrState, u.addrZip, ({ resident: "No (resident)", nonresident: "Yes", unknown: "Unknown (no zip)" } as const)[jcStatus(u.addrZip, settings.jcZips)]]));
  return wb;
}

/** Writes the workbook to disk safely (temp file, then rename) and keeps a dated copy once a day. Returns the file path. */
export async function saveExcelToDisk(now = new Date()): Promise<{ file: string; bytes: number }> {
  await mkdir(EXPORT_DIR, { recursive: true });
  const buf = Buffer.from(await (await buildWorkbook(now)).xlsx.writeBuffer());
  if (buf.length < 2000) throw new Error(`Excel file looks too small (${buf.length} bytes).`);
  const { writeFile, copyFile } = await import("fs/promises");
  const latest = path.join(EXPORT_DIR, "cream-data-latest.xlsx");
  const tmp = `${latest}.tmp`;
  await writeFile(tmp, buf);
  await rename(tmp, latest);
  const dated = path.join(EXPORT_DIR, excelFileName(todayNY(now)));
  await writeFile(dated, buf);
  const second = process.env.BACKUP_COPY_DIR;
  if (second) {
    const dir = path.join(second, "exports");
    await mkdir(dir, { recursive: true });
    await copyFile(latest, path.join(dir, "cream-data-latest.xlsx"));
    await copyFile(dated, path.join(dir, path.basename(dated)));
  }
  for (const old of pruneExcel(await readdir(EXPORT_DIR))) await unlink(path.join(EXPORT_DIR, old)).catch(() => {});
  return { file: latest, bytes: buf.length };
}
