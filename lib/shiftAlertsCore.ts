/**
 * Pure logic for the two shift alerts (no database, no network, so it can be unit tested):
 *   1. 4+ hours past the scheduled end and still clocked in
 *   2. scheduled 6+ hours, but no break of 20+ minutes during the shift
 * plus the Note To File PDF.
 */
import { addDays, fmtDateLong, minutesToLabel, nyLocalToUtc } from "./time";
import { employeeNotesPath } from "./driveCore";

export const OVERSTAY_HOURS = 4;
export const BREAK_SCHEDULE_MIN = 6 * 60; // scheduled this long or more => a break is expected
export const BREAK_MIN_GAP = 20; // minutes clocked out to count as a break
export const ALERT_HOUR_NY = 8; // the next-morning alert goes out at 8am New York time

export type Sched = { startMin: number | null; endMin: number | null };
export type Window = { startMin: number; endMin: number; minutes: number };
export type Punch = { clockIn: Date; clockOut: Date | null };

/** Combine one person's rows for one day: earliest start, latest end, and the total minutes actually scheduled. */
export function scheduledWindow(rows: Sched[]): Window | null {
  const iv = rows
    .filter((r): r is { startMin: number; endMin: number } => r.startMin !== null && r.endMin !== null)
    .map((r) => ({ s: r.startMin, e: r.endMin <= r.startMin ? r.endMin + 1440 : r.endMin })) // overnight shifts
    .sort((a, b) => a.s - b.s);
  if (iv.length === 0) return null;
  const merged: { s: number; e: number }[] = [];
  for (const x of iv) {
    const last = merged[merged.length - 1];
    if (last && x.s <= last.e) last.e = Math.max(last.e, x.e);
    else merged.push({ ...x });
  }
  return { startMin: merged[0].s, endMin: merged[merged.length - 1].e, minutes: merged.reduce((t, m) => t + (m.e - m.s), 0) };
}

/** A New York date plus minutes-after-midnight as a real instant (DST-safe; minutes may run past 1440). */
export function minuteToInstant(date: string, min: number): Date {
  const dayShift = Math.floor(min / 1440);
  const rem = min - dayShift * 1440;
  return nyLocalToUtc(addDays(date, dayShift), Math.floor(rem / 60), rem % 60);
}

/** The moment an open punch becomes an overstay: scheduled end + 4 hours. */
export function overstayAt(date: string, w: Window): Date {
  return new Date(minuteToInstant(date, w.endMin).getTime() + OVERSTAY_HOURS * 3600_000);
}

export function isOverstay(p: Punch, date: string, w: Window | null, now: Date): boolean {
  return p.clockOut === null && w !== null && now.getTime() >= overstayAt(date, w).getTime();
}

const mins = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60000;

/** True when the punches show: clock out for 20+ minutes during the scheduled shift, then clock back in. */
export function tookBreak(punches: Punch[], date: string, w: Window): boolean {
  const done = punches.filter((p): p is { clockIn: Date; clockOut: Date } => p.clockOut !== null).sort((a, b) => a.clockIn.getTime() - b.clockIn.getTime());
  const open = punches.some((p) => p.clockOut === null);
  const from = minuteToInstant(date, w.startMin).getTime();
  const to = minuteToInstant(date, w.endMin).getTime();
  for (let i = 0; i < done.length; i++) {
    const outAt = done[i].clockOut;
    const next = done[i + 1]?.clockIn ?? (open ? punches.find((p) => p.clockOut === null)!.clockIn : null);
    if (!next) continue;
    if (mins(outAt, next) >= BREAK_MIN_GAP && outAt.getTime() >= from && outAt.getTime() < to) return true;
  }
  return false;
}

export type BreakVerdict = { alert: boolean; workedMin: number; reason: string };

/**
 * Should the managers be asked about this employee-day?
 * Yes only when: scheduled 6+ hours, they actually worked (and finished), clocked 6+ hours, and took no 20-minute break.
 * Skipped while a punch is still open, so a forgotten clock-out is not mistaken for "no break" (it is checked again later).
 */
export function breakVerdict(punches: Punch[], date: string, w: Window | null): BreakVerdict {
  if (!w || w.minutes < BREAK_SCHEDULE_MIN) return { alert: false, workedMin: 0, reason: "scheduled under 6 hours" };
  if (punches.length === 0) return { alert: false, workedMin: 0, reason: "no punches" };
  if (punches.some((p) => p.clockOut === null)) return { alert: false, workedMin: 0, reason: "still clocked in" };
  const workedMin = Math.round(punches.reduce((t, p) => t + mins(p.clockIn, p.clockOut!), 0));
  if (workedMin < BREAK_SCHEDULE_MIN) return { alert: false, workedMin, reason: "worked under 6 hours" };
  if (tookBreak(punches, date, w)) return { alert: false, workedMin, reason: "took a break" };
  return { alert: true, workedMin, reason: "no break" };
}

/** Dates (oldest first) whose break check is due: only after 8am NY, yesterday and up to 2 days earlier, never before `since`. */
export function breakDatesDue(todayNY: string, nyHour: number, since: string): string[] {
  if (nyHour < ALERT_HOUR_NY) return [];
  return [3, 2, 1].map((n) => addDays(todayNY, -n)).filter((d) => d >= since);
}

/* ---------- wording ---------- */
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clock = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, "0")}m`;

export function punchSummary(punches: Punch[]): string {
  return [...punches].sort((a, b) => a.clockIn.getTime() - b.clockIn.getTime())
    .map((p) => `${clock(p.clockIn)} to ${p.clockOut ? clock(p.clockOut) : "(still clocked in)"}`).join(", ");
}

export function overstayEmail(a: { name: string; date: string; w: Window; clockIn: Date; now: Date; appUrl: string }) {
  const sched = `${minutesToLabel(a.w.startMin)} to ${minutesToLabel(a.w.endMin % 1440)}`;
  const over = Math.floor(mins(minuteToInstant(a.date, a.w.endMin), a.now) / 60);
  const subject = `${a.name} is still clocked in, ${over}+ hours past their shift`;
  const html = `<p><b>${esc(a.name)}</b> is still clocked in, ${OVERSTAY_HOURS}+ hours after their scheduled shift ended.</p>
<p>Scheduled: ${esc(fmtDateLong(a.date))}, ${esc(sched)}.<br>Clocked in at ${esc(clock(a.clockIn))} and has not clocked out.</p>
<p>They may have <b>forgotten to clock out</b>, or they may still be working. Please check, and if it was a missed clock-out, correct the time card:
<a href="${esc(a.appUrl)}/manager/timecards">${esc(a.appUrl)}/manager/timecards</a></p>`;
  return { subject, html, popup: `${a.name} is still clocked in, ${OVERSTAY_HOURS}+ hours past the end of their shift (${sched}). They may have forgotten to clock out. Check Time Cards.` };
}

export function breakEmail(a: { name: string; date: string; w: Window; workedMin: number; punches: Punch[]; appUrl: string }) {
  const sched = `${minutesToLabel(a.w.startMin)} to ${minutesToLabel(a.w.endMin % 1440)}`;
  const subject = `Approve? ${a.name} took no break on ${fmtDateLong(a.date)}`;
  const html = `<p><b>${esc(a.name)}</b> was scheduled for ${esc(hm(a.w.minutes))} on ${esc(fmtDateLong(a.date))} (${esc(sched)}) and did not take a break.</p>
<p>Punches: ${esc(punchSummary(a.punches))}<br>Total clocked: ${esc(hm(a.workedMin))}. No clock-out of ${BREAK_MIN_GAP}+ minutes was recorded during the shift.</p>
<p><b>Is it approved for this employee not to take a break?</b></p>
<p>Answer <b>Approved</b> or <b>Not approved</b> here (sign-in required):<br><a href="${esc(a.appUrl)}/manager/breaks">${esc(a.appUrl)}/manager/breaks</a></p>
<p>If you choose <b>Not approved</b>, a Note To File is created right away and saved in the employee's folder in Google Drive (HR &amp; Employee Records &gt; Employees - Active &gt; the employee &gt; Note To Files).</p>`;
  return { subject, html, popup: `${a.name} was scheduled ${hm(a.w.minutes)} on ${fmtDateLong(a.date)} and took no break. Is that approved? Answer under Manager > Break Alerts.` };
}

/* ---------- Note To File ---------- */
export type NoteInput = {
  name: string; jobTitle: string; date: string; w: Window; punches: Punch[]; workedMin: number;
  decidedBy: string; decidedAt: Date;
};

export const noteFolder = (employee: string) => employeeNotesPath(employee);
export const noteFileName = (date: string) => `Note to File - ${date} - No break taken.pdf`;

export function noteLines(n: NoteInput): { text: string; bold?: boolean; gap?: boolean }[] {
  const sched = `${minutesToLabel(n.w.startMin)} to ${minutesToLabel(n.w.endMin % 1440)}`;
  const when = n.decidedAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "long", timeStyle: "short" });
  return [
    { text: "CREAM  -  NOTE TO FILE", bold: true },
    { text: "", gap: true },
    { text: `Employee: ${n.name}${n.jobTitle ? ` (${n.jobTitle})` : ""}` },
    { text: `Date of shift: ${fmtDateLong(n.date)}` },
    { text: `Scheduled: ${sched} (${hm(n.w.minutes)})` },
    { text: `Time clock: ${punchSummary(n.punches)}` },
    { text: `Total clocked: ${hm(n.workedMin)}` },
    { text: "", gap: true },
    { text: "What happened", bold: true },
    { text: `The employee was scheduled for 6 or more hours and the time clock shows no break of at least ${BREAK_MIN_GAP} minutes (clock out, then clock back in) during the shift.` },
    { text: "", gap: true },
    { text: "Manager decision", bold: true },
    { text: `Skipping the break was NOT approved. Decided by ${n.decidedBy} on ${when}.` },
    { text: "", gap: true },
    { text: "Employees scheduled for 6 or more hours are expected to take a break of at least 20 minutes during their shift." },
    { text: "", gap: true },
    { text: "" },
    { text: "Manager signature: ______________________________   Date: ______________" },
    { text: "" },
    { text: "Employee signature: _____________________________   Date: ______________" },
  ];
}

/** Word-wraps to a width (in characters). */
export function wrap(text: string, width: number): string[] {
  if (!text) return [""];
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    if (line && (line + " " + w).length > width) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w;
  }
  out.push(line);
  return out;
}

const pdfText = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "?").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** A small, dependency-free PDF (Letter, Helvetica). Enough for a one-page note; flows to more pages if ever needed. */
export function buildPdf(lines: { text: string; bold?: boolean }[]): Buffer {
  const W = 612, H = 792, left = 64, top = 730, lead = 17, perPage = 38;
  const rows: { t: string; bold: boolean; size: number }[] = [];
  for (const l of lines) for (const w of wrap(l.text, l.bold ? 60 : 88)) rows.push({ t: w, bold: !!l.bold, size: l.bold ? 13 : 11 });
  const pages: typeof rows[] = [];
  for (let i = 0; i < rows.length; i += perPage) pages.push(rows.slice(i, i + perPage));
  if (pages.length === 0) pages.push([]);

  const objs: string[] = [];
  const add = (s: string) => { objs.push(s); return objs.length; };
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`); // page objects are 6, 8, ...
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  pages.forEach((pg, i) => {
    const body = pg.map((r, k) => `BT /${r.bold ? "F2" : "F1"} ${r.size} Tf ${left} ${top - k * lead} Td (${pdfText(r.t)}) Tj ET`).join("\n");
    add(`<< /Length ${Buffer.byteLength(body, "latin1")} >>\nstream\n${body}\nendstream`);
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`);
  });
  let out = "%PDF-1.4\n";
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, "latin1")); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export const buildNotePdf = (n: NoteInput) => buildPdf(noteLines(n));
