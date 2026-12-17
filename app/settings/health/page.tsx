import { driveConfigured } from "@/lib/driveCore";
import Flash from "@/components/Flash";
import { backupNow, excelNow, runChecksNow, sendTestAlert, sendTestEmail } from "../../manager/actions";
import { graphConfigured } from "@/lib/mailer";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getStatus } from "@/lib/monitor";
import { alertChannels } from "@/lib/sentinel";
import { fmtDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m < 120 ? `${m} min ago` : `${Math.round(m / 60)} hours ago`;
};

export default async function Health({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireAdmin();
  const [beat, okTick, backupRaw, alerts, lastPunch, excelRaw, driveRaw, mails] = await Promise.all([
    getStatus("heartbeat"),
    getStatus("lastOkTick"),
    getStatus("lastBackup"),
    prisma.alertLog.findMany({ orderBy: { createdAt: "desc" }, take: 15 }),
    prisma.timeEntry.findFirst({ orderBy: { createdAt: "desc" } }),
    getStatus("lastExcel"),
    getStatus("lastDrive"),
    prisma.emailLog.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
  ]);
  const drive = driveRaw ? (JSON.parse(driveRaw) as { at: string; note: string }) : null;
  const excel = excelRaw ? (JSON.parse(excelRaw) as { at: string; file: string; bytes: number }) : null;
  const backup = backupRaw ? (JSON.parse(backupRaw) as { at: string; file: string; bytes: number }) : null;
  const ch = alertChannels();
  const fresh = okTick ? Date.now() - new Date(okTick).getTime() < 5 * 60_000 : false;
  const noChannel = !ch.ntfy && !ch.webhook && !ch.email;
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2>System health</h2>
        <p><span className={`badge ${fresh ? "APPROVED" : "DENIED"}`}>{fresh ? "All checks passing" : "Checks not passing or not running"}</span></p>
        <table>
          <tbody>
            <tr><th>Last full check passed</th><td>{ago(okTick)}</td></tr>
            <tr><th>Database last confirmed saving data</th><td>{ago(beat)}</td></tr>
            <tr><th>Last backup</th><td>{backup ? `${ago(backup.at)} · ${backup.file} · ${Math.round(backup.bytes / 1024)} KB` : "none yet"}</td></tr>
            <tr><th>Last Excel save</th><td>{excel ? `${ago(excel.at)} · ${excel.file} · ${Math.round(excel.bytes / 1024)} KB (saved in the data/exports folder)` : "none yet"}</td></tr>
            <tr><th>Google Drive copy</th><td>{driveConfigured() ? (drive ? `${ago(drive.at)} · ${drive.note}` : "connected, waiting for the first upload") : "not connected (see DEPLOY.md)"}</td></tr>
            <tr><th>Most recent punch record created</th><td>{lastPunch ? fmtDateTime(lastPunch.createdAt) : "none"}</td></tr>
          </tbody>
        </table>
        <div className="row" style={{ marginTop: "1rem" }}>
          <form action={runChecksNow}><button className="ghost">Run checks now</button></form>
          <form action={excelNow}><button className="ghost">Save Excel now</button></form>
          <form action={backupNow}><button className="ghost">Back up now</button></form>
          <form action={sendTestAlert}><button>Send a test alert</button></form>
          <form action={sendTestEmail}><button>Send a test email</button></form>
        </div>
      </section>

      <section className="card">
        <h2>How you are alerted</h2>
        {noChannel && <div className="msg error">No alert channel is set up, so a failure would NOT reach you. Set NTFY_TOPIC (phone push) and/or connect Microsoft email.</div>}
        <ul>
          <li>Phone push (ntfy): <strong>{ch.ntfy ? "on" : "off"}</strong></li>
          <li>Email (Microsoft 365): <strong>{ch.email ? "on" : "off (alert emails are only logged)"}</strong></li>
          <li>Webhook (Slack/Teams): <strong>{ch.webhook ? "on" : "off"}</strong></li>
          <li>Outside watchdog (healthchecks.io): <strong>{ch.healthcheck ? "on, it alerts you if this site stops" : "off"}</strong></li>
        </ul>
        <p className="muted">The watchdog matters most: if the whole site or computer goes down it cannot send its own alert, so an outside service notices the missing heartbeat.</p>
      </section>

      <section className="card">
        <h2>Emails</h2>
        {!graphConfigured() && <div className="msg error">Microsoft email is NOT connected, so no email is being sent. Time-off emails are only being saved in the list below (status LOGGED). Follow "Connect Outlook" in the README to turn them on.</div>}
        <p className="muted">Every time-off email goes to the person who asked, with all active managers copied.</p>
        <table>
          <thead><tr><th>When</th><th>To</th><th>Cc</th><th>Subject</th><th>Status</th></tr></thead>
          <tbody>
            {mails.length === 0 && <tr><td colSpan={5} className="muted">No emails yet.</td></tr>}
            {mails.map((m: { id: string; createdAt: Date; to: string; cc: string; subject: string; status: string; error: string }) => (
              <tr key={m.id}><td>{fmtDateTime(m.createdAt)}</td><td>{m.to}</td><td>{m.cc || "-"}</td><td>{m.subject}{m.error && <div className="muted">{m.error}</div>}</td><td><span className={`badge ${m.status === "SENT" ? "APPROVED" : "DENIED"}`}>{m.status === "LOGGED" ? "NOT SENT (not connected)" : m.status}</span></td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Recent alerts</h2>
        <table>
          <thead><tr><th>When</th><th>Level</th><th>What</th><th>Reached you by</th></tr></thead>
          <tbody>
            {alerts.length === 0 && <tr><td colSpan={4} className="muted">No alerts.</td></tr>}
            {alerts.map((a: { id: string; createdAt: Date; severity: string; title: string; detail: string; delivered: string }) => (
              <tr key={a.id}><td>{fmtDateTime(a.createdAt)}</td><td>{a.severity}</td><td><strong>{a.title}</strong><div className="muted">{a.detail}</div></td><td>{a.delivered || <strong>nothing</strong>}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
