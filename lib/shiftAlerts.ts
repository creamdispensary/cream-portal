import { prisma } from "./db";
import { retryManualNotes } from "./notesToFile";
import { driveConfigured } from "./driveCore";
import { sendMail } from "./mailer";
import { notify } from "./notify";
import { isOverstay, overstayEmail, scheduledWindow } from "./shiftAlertsCore";
import { toNYDate } from "./time";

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

/** Alert: someone is still clocked in 4+ hours after the end of their scheduled shift. Once per punch. */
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

/** Everything the background check runs: the overstay alert, plus retrying any manager-written Notes To File that did not reach Drive. */
export async function runShiftAlerts(now = new Date()) {
  const manualNotesRetried = driveConfigured() ? await retryManualNotes().catch(() => 0) : 0;
  return { ...(await checkOverstays(now)), manualNotesRetried };
}
