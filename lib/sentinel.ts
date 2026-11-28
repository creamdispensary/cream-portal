import { appendFile, mkdir } from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { sendMail } from "./mailer";
import { shouldSend } from "./throttle";

/** Folder for the journal, alert log and backups' default home. Set DATA_DIR to put it somewhere safer. */
export { DATA_DIR } from "./paths";
import { DATA_DIR } from "./paths";

export type Severity = "critical" | "warning" | "info";
const lastSent = new Map<string, number>();
const active = new Set<string>();


const ascii = (s: string) => s.replace(/[^\x20-\x7e]/g, "").slice(0, 120);
const timeout = () => AbortSignal.timeout(8000);

export const alertChannels = () => ({
  ntfy: Boolean(process.env.NTFY_TOPIC),
  webhook: Boolean(process.env.ALERT_WEBHOOK_URL),
  email: Boolean(process.env.MS_TENANT_ID && process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET),
  healthcheck: Boolean(process.env.HEALTHCHECKS_URL),
});

async function deliver(severity: Severity, title: string, detail: string): Promise<string[]> {
  const delivered: string[] = [];
  const text = `${title}\n${detail}`;
  // 1) phone push (ntfy): independent of Microsoft and of this database
  if (process.env.NTFY_TOPIC) {
    try {
      const r = await fetch(`${process.env.NTFY_SERVER ?? "https://ntfy.sh"}/${encodeURIComponent(process.env.NTFY_TOPIC)}`, {
        method: "POST",
        headers: { Title: ascii(title), Priority: severity === "critical" ? "5" : severity === "warning" ? "4" : "3", Tags: severity === "info" ? "white_check_mark" : "rotating_light" },
        body: detail.slice(0, 3000),
        signal: timeout(),
      });
      if (r.ok) delivered.push("phone push");
    } catch {}
  }
  // 2) optional webhook (Slack, Teams, Discord, etc.)
  if (process.env.ALERT_WEBHOOK_URL) {
    try {
      const r = await fetch(process.env.ALERT_WEBHOOK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, content: text }), signal: timeout() });
      if (r.ok) delivered.push("webhook");
    } catch {}
  }
  // 3) email (only counts when Microsoft is configured and actually sent it)
  try {
    const html = `<p><strong>${title.replace(/</g, "&lt;")}</strong></p><pre>${detail.replace(/</g, "&lt;")}</pre>`;
    const status = await sendMail({ to: process.env.ALERT_TO ?? "info@cream.online", cc: (process.env.ALERT_CC ?? "").split(",").map((x) => x.trim()).filter(Boolean), subject: `[CREAM portal] ${title}`, html, text });
    if (status === "SENT") delivered.push("email");
  } catch {}
  return delivered;
}

/** Records an alert in a plain file (works even if the database is the thing that broke). */
async function fileLog(line: string) {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    await appendFile(path.join(DATA_DIR, "alerts.log"), line + "\n");
  } catch {}
}

/** Sends an alert on every configured channel, at most once per `repeatMin` minutes for the same key. */
export async function raiseAlert(a: { key: string; title: string; detail: string; severity?: Severity; repeatMin?: number }) {
  const severity = a.severity ?? "critical";
  const now = Date.now();
  active.add(a.key);
  const stamp = new Date(now).toISOString();
  if (!shouldSend(lastSent.get(a.key), now, (a.repeatMin ?? 30) * 60_000)) {
    await fileLog(`${stamp} [${severity}] (repeat, not re-sent) ${a.key}: ${a.title} | ${a.detail}`);
    return { sent: false, delivered: [] as string[] };
  }
  lastSent.set(a.key, now);
  const delivered = await deliver(severity, a.title, a.detail);
  await fileLog(`${stamp} [${severity}] ${a.key}: ${a.title} | ${a.detail} | delivered: ${delivered.join(", ") || "NOTHING"}`);
  if (delivered.length === 0) console.error(`!!! ALERT NOT DELIVERED (no channel worked): ${a.title} - ${a.detail}`);
  try {
    await prisma.alertLog.create({ data: { key: a.key, severity, title: a.title, detail: a.detail, delivered: delivered.join(", ") } });
  } catch {}
  return { sent: true, delivered };
}

/** Sends a one-time "all clear" if this problem had been reported. */
export async function clearAlert(key: string, title: string) {
  if (!active.delete(key)) return;
  lastSent.delete(key);
  await raiseAlert({ key: `${key}-recovered`, title: `Recovered: ${title}`, detail: "The problem has cleared.", severity: "info", repeatMin: 0 });
  active.delete(`${key}-recovered`);
}
