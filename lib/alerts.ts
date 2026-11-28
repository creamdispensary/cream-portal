import { prisma } from "./db";
import { esc, sendMail } from "./mailer";
import { fmtDateTime, fmtDuration } from "./time";

export const LONG_SHIFT_HOURS = 10;

/**
 * Emails info@ (cc John, Nicole, Heinrich) once per shift when someone has been clocked in 10+ hours.
 * Safe to call as often as you like: each shift alerts once, and a failed send is retried next call.
 */
export async function checkLongShifts(now = new Date()) {
  const cutoff = new Date(now.getTime() - LONG_SHIFT_HOURS * 3600_000);
  const open = await prisma.timeEntry.findMany({
    where: { clockOut: null, alertSent: false, clockIn: { lte: cutoff } },
    include: { user: true },
  });
  const to = process.env.ALERT_TO ?? "info@cream.online";
  const cc = (process.env.ALERT_CC ?? "John@cream.online,Nicole@cream.online,heinrich@cream.online").split(",").map((s) => s.trim());
  let sent = 0;
  for (const e of open) {
    const mins = (now.getTime() - e.clockIn.getTime()) / 60000;
    const subject = `Clock alert: ${e.user.name} has been clocked in for ${fmtDuration(mins)}`;
    const text = `${e.user.name} clocked in at ${fmtDateTime(e.clockIn)} and is still clocked in (${fmtDuration(mins)}). They may have forgotten to clock out. A manager can correct the time card in the portal.`;
    const status = await sendMail({ to, cc, subject, text, html: `<p>${esc(text)}</p>` });
    if (status !== "FAILED") {
      await prisma.timeEntry.update({ where: { id: e.id }, data: { alertSent: true } });
      sent++;
    }
  }
  return { checked: open.length, sent };
}
