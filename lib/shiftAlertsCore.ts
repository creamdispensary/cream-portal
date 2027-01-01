/**
 * Pure logic for the shift alert (no database, no network, so it can be unit tested):
 * someone still clocked in 4+ hours past the end of their scheduled shift.
 * Also holds the small PDF builder used by the Notes To File.
 */
import { addDays, fmtDateLong, minutesToLabel, nyLocalToUtc } from "./time";

export const OVERSTAY_HOURS = 4;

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

/* ---------- wording ---------- */
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clock = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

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

/* ---------- PDF ---------- */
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
  for (const l of lines) {
    if (l.text === "\f") { rows.push({ t: "\f", bold: false, size: 11 }); continue; } // "\f" = start a new page
    for (const w of wrap(l.text, l.bold ? 60 : 88)) rows.push({ t: w, bold: !!l.bold, size: l.bold ? 13 : 11 });
  }
  const pages: typeof rows[] = [];
  let cur: typeof rows = [];
  for (const r of rows) {
    if (r.t === "\f") { if (cur.length) { pages.push(cur); cur = []; } continue; }
    cur.push(r);
    if (cur.length === perPage) { pages.push(cur); cur = []; }
  }
  if (cur.length) pages.push(cur);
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

