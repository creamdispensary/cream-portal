import { prisma } from "./db";
import { putEmployeeNote } from "./drive";
import { retryManualNotes } from "./notesToFile";
import { driveConfigured } from "./driveCore";
import { sendMail } from "./mailer";
import { notify } from "./notify";
import {
  breakDatesDue, breakEmail, breakVerdict, buildNotePdf, isOverstay, noteFileName, noteFolder,
  overstayEmail, punchSummary, scheduledWindow, type Punch,
} from "./shiftAlertsCore";
import { dayBoundsUtc, nyParts, toNYDate, todayNY } from "./time";

const getStatus = async (key: string) => (await prisma.systemStatus.findUnique({ where: { key } }))?.value ?? null;
const setStatus = (key: string, value: string) => prisma.systemStatus.upsert({ where: { key }, create: { key, value }, update: { value } });

const appUrl = () => (process.env.APP_URL ?? "https://cream-portal.onrender.com").replace(/\/$/, "");

type Manager = { id: string; email: string };
async function managers(): Promise<Manager[]> {
  return prisma.user.findMany({ where: { active: true, role: { in: ["MANAGER", "ADMIN"] } }, select: { id: true, email: true } });
}

/** One email to all managers (first is To, the rest Cc) plus a popup on each manager's dashboard. */
async function tellManagers(subject: string, html: string, popupTitle: string, popup: string) {
  const ms = await managers();
  const list = ms.map((m) => m.email);
  if (list.length === 0) list.push(process.env.ALERT_TO ?? "info@cream.online");
  const status = await sendMail({ to: list[0], cc: list.slice(1), subject, html, text: html.replace(/<[^>]+>/g, " ") });
  for (const m of ms) await notify(m.id, popupTitle, popup).catch(() => {});
  return status;
}

/** Alert 1: someone is still clocked in 4+ hours after the end of their scheduled shift. Once per punch. */
export async function checkOverstays(now = new Date()) {
  const open = await prisma.timeEntry.findMany({
    where: { clockOut: null, overstayAlertSent: false, clockIn: { gte: new Date(now.getTime() - 3 * 86400_000) } },
    include: { user: true },
  });
  let sent = 0;
  for (const e of open) {
    const date = toNYDate(e.clockIn);
    const rows = await prisma.scheduleShift.findMany({ where: { userId: e.userId, date } });
    const w = scheduledWindow(rows);
    if (!isOverstay({ clockIn: e.clockIn, clockOut: null }, date, w, now)) continue;
    const m = overstayEmail({ name: e.user.name, date, w: w!, clockIn: e.clockIn, now, appUrl: appUrl() });
    const status = await tellManagers(m.subject, m.html, "Still clocked in?", m.popup);
    if (status !== "FAILED") { await prisma.timeEntry.update({ where: { id: e.id }, data: { overstayAlertSent: true } }); sent++; }
  }
  return { overstaySent: sent };
}

/** Alert 2: at 8am (New York) ask the managers about anyone scheduled 6+ hours who took no break the day before. */
export async function checkBreaks(now = new Date()) {
  const today = todayNY(now);
  let since = await getStatus("breakAlertsSince");
  if (!since) { since = today; await setStatus("breakAlertsSince", since); } // never alert about days before this went live
  let asked = 0;
  for (const date of breakDatesDue(today, nyParts(now).h, since)) {
    const shifts = await prisma.scheduleShift.findMany({ where: { date, userId: { not: null }, startMin: { not: null } } });
    const byUser = new Map<string, typeof shifts>();
    for (const s of shifts) byUser.set(s.userId!, [...(byUser.get(s.userId!) ?? []), s]);
    const [from, to] = dayBoundsUtc(date);
    for (const [userId, rows] of byUser) {
      const w = scheduledWindow(rows);
      if (!w) continue;
      const existing = await prisma.breakCheck.findUnique({ where: { userId_date: { userId, date } } });
      if (existing?.alertedAt) continue;
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user || !user.active || user.payType === "SALARY") continue; // salaried staff do not use the time clock
      const entries = await prisma.timeEntry.findMany({ where: { userId, clockIn: { gte: from, lt: to } }, orderBy: { clockIn: "asc" } });
      const punches: Punch[] = entries.map((e: { clockIn: Date; clockOut: Date | null }) => ({ clockIn: e.clockIn, clockOut: e.clockOut }));
      const v = breakVerdict(punches, date, w);
      if (!v.alert) continue;
      const row = existing ?? await prisma.breakCheck.create({ data: { userId, date, scheduledMin: w.minutes, workedMin: v.workedMin, detail: punchSummary(punches) } });
      const m = breakEmail({ name: user.name, date, w, workedMin: v.workedMin, punches, appUrl: appUrl() });
      const status = await tellManagers(m.subject, m.html, "No break: approved?", m.popup);
      if (status !== "FAILED") { await prisma.breakCheck.update({ where: { id: row.id }, data: { alertedAt: new Date() } }); asked++; }
    }
  }
  return { breakQuestionsSent: asked };
}

/** Builds the Note To File for a denied break check (same bytes every time, so it can be regenerated for download or retry). */
export async function noteForBreakCheck(id: string) {
  const bc = await prisma.breakCheck.findUnique({ where: { id }, include: { user: true } });
  if (!bc) return null;
  const [from, to] = dayBoundsUtc(bc.date);
  const entries = await prisma.timeEntry.findMany({ where: { userId: bc.userId, clockIn: { gte: from, lt: to } }, orderBy: { clockIn: "asc" } });
  const rows = await prisma.scheduleShift.findMany({ where: { userId: bc.userId, date: bc.date } });
  const w = scheduledWindow(rows) ?? { startMin: 0, endMin: bc.scheduledMin, minutes: bc.scheduledMin };
  const pdf = buildNotePdf({
    name: bc.user.name, jobTitle: bc.user.jobTitle, date: bc.date, w,
    punches: entries.map((e: { clockIn: Date; clockOut: Date | null }) => ({ clockIn: e.clockIn, clockOut: e.clockOut })),
    workedMin: bc.workedMin, decidedBy: bc.decidedByName || "a manager", decidedAt: bc.decidedAt ?? new Date(),
  });
  return { bc, pdf, folder: noteFolder(bc.user.name), file: noteFileName(bc.date) };
}

/** Saves the Note To File into the employee's Drive folder and records whether that worked. */
export async function saveNoteToDrive(id: string): Promise<{ ok: boolean; message: string }> {
  const n = await noteForBreakCheck(id);
  if (!n) return { ok: false, message: "That alert no longer exists." };
  if (!driveConfigured()) {
    await prisma.breakCheck.update({ where: { id }, data: { noteStatus: "FAILED", noteError: "Google Drive is not connected yet." } });
    return { ok: false, message: "Google Drive is not connected yet, so the note was not saved there. You can download it and retry later." };
  }
  try {
    const folder = await putEmployeeNote(n.bc.user.name, n.file, n.pdf, "application/pdf");
    await prisma.breakCheck.update({ where: { id }, data: { noteStatus: "SAVED", noteError: "", noteFile: `${folder}/${n.file}` } });
    return { ok: true, message: `Note To File saved in Drive: ${folder}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.breakCheck.update({ where: { id }, data: { noteStatus: "FAILED", noteError: msg.slice(0, 300) } });
    return { ok: false, message: `The note could not be saved to Drive (${msg.slice(0, 120)}). It will be retried automatically.` };
  }
}

/** Notes that failed to upload are retried by the background check. */
export async function retryFailedNotes() {
  const last = Number((await getStatus("lastNoteRetry")) ?? 0);
  if (Date.now() - last < 10 * 60_000) return { notesRetried: 0 };
  await setStatus("lastNoteRetry", String(Date.now()));
  const bad = await prisma.breakCheck.findMany({ where: { status: "DENIED", noteStatus: { not: "SAVED" } }, take: 10 });
  for (const b of bad) await saveNoteToDrive(b.id);
  const manual = await retryManualNotes().catch(() => 0);
  return { notesRetried: bad.length + manual };
}

/** Everything the background check runs: both alerts, plus retrying any Drive uploads that failed. */
export async function runShiftAlerts(now = new Date()) {
  return { ...(await checkOverstays(now)), ...(await checkBreaks(now)), ...(driveConfigured() ? await retryFailedNotes() : {}) };
}
